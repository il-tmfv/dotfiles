// Quick send: ряд кнопок под панелью агента. Каждая вставляет в промпт активной панели
// команду /skill:<имя> с пробелом в конце, без Enter — дописываете аргументы и отправляете сами.
// Скиллы не захардкожены: ряд читается из ~/.agents/skills/<prefix>*/SKILL.md (обновляется
// раз в 10 минут), берутся те, у кого в frontmatter disable-model-invocation: true —
// их модель сама не подхватывает, вызывать должны вы. Настройки — в config.js.
//
// Клик по кнопке мода фокус у терминала не забирает (нет track_focus и полей ввода).
// Если мод лежит там, где клик забирает клавиатуру (своя панель, окно с полем),
// focused().terminal пуст — тогда берём последний терминал, имевший фокус (remember()).

import { View, div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { agents, checking, closeOverlay, exec, focused, home, notify, placement, props, readTextFile, run, theme } from "herdr";
import config from "./config.js";

// Первая секция "---" в SKILL.md: по одной строке `key: value` на ключ.
function frontmatter(src) {
  const lines = (src ?? "").split("\n");
  const out = {};
  if (lines[0]?.trim() !== "---") return out;
  for (const line of lines.slice(1)) {
    if (line.trim() === "---") break;
    const m = /^([A-Za-z-]+):\s*(.*)$/.exec(line);
    if (m) out[m[1]] = m[2].trim();
  }
  return out;
}

const ACRONYMS = ["QA", "OCR", "TDD", "PR", "ADR", "API", "UI", "DB", "SMS"];

// tmfv-qa-guide → "QA guide", tmfv-to-spec → "To spec": заглавная только в первом слове,
// аббревиатуры — целиком.
function titleCase(base) {
  const up = (w) => (ACRONYMS.includes(w.toUpperCase()) ? w.toUpperCase() : null);
  return base
    .split("-")
    .map((w, i) => up(w) ?? (w ? (i === 0 ? w[0].toUpperCase() : w[0].toLowerCase()) + w.slice(1) : w))
    .join(" ");
}

// Порядок ряда из config.order: группы — вложенные массивы (плоский список — одна группа,
// без разделителей). Имени — позиция в общем порядке и номер группы.
function orderIndex() {
  const groups = config.order.map((group) => (Array.isArray(group) ? group : [group]));
  const at = new Map();
  let rank = 0;
  groups.forEach((names, group) => {
    names.forEach((name) => {
      at.set(name, { rank: rank++, group });
    });
  });
  return { at, total: rank, groups: groups.length };
}

export default class QuickSend extends View {
  init(_props, cx) {
    this.last = null; // последний терминал с клавиатурой
    this.size = null; // ширина ряда в layout (в попапе не важна)
    this.skills = null; // null: ещё не прочитаны
    this.error = null; // почему не получилось прочитать
    if (checking()) return;
    this.refresh(cx);
    cx.timer.every(600000, (cx) => this.refresh(cx));
  }

  // Скиллы читаются процессом и файлами — через spawn, как в остальных модах.
  refresh(cx) {
    cx.spawn(async (cx) => {
      try {
        await this.loadSkills();
        this.error = null;
      } catch (e) {
        this.error = String(e?.message ?? e).trim();
      }
      cx.notify();
    });
  }

  async loadSkills() {
    const dir = `${home()}/.agents/skills`;
    const list = await exec("/bin/ls", ["-1", dir]);
    if (list.code !== 0) throw new Error((list.stderr || list.stdout || "").trim() || `ls: код ${list.code}`);
    const found = [];
    const folders = list.stdout.split("\n").map((s) => s.trim()).filter((n) => n.startsWith(config.prefix) && n.length > config.prefix.length);
    for (const folder of folders) {
      const src = await readTextFile(`${dir}/${folder}/SKILL.md`);
      const fm = frontmatter(src);
      const name = fm.name ?? folder;
      if (fm["disable-model-invocation"] === "true") found.push(this.skillButton(name, fm.description ?? ""));
    }
    // Известные — в порядке конвейера, новые — после них по алфавиту (своя группа).
    const { at, total, groups } = orderIndex();
    const place = (s) => at.get(s.name) ?? { rank: total, group: groups };
    found.sort((a, b) => place(a).rank - place(b).rank || a.label.localeCompare(b.label));
    found.forEach((s) => {
      s.group = place(s).group;
    });
    this.skills = found;
  }

  skillButton(name, description) {
    return {
      name,
      label: config.labels[name] ?? titleCase(name.slice(config.prefix.length)),
      text: `/skill:${name} `,
      hint: description.replace(/^Only when the user asks for it by name\.?\s*/i, ""),
    };
  }

  // Вызывается из render(): тот перерисовывается при каждой смене фокуса.
  remember() {
    const current = focused()?.terminal;
    if (current) this.last = current;
  }

  target() {
    return focused()?.terminal ?? this.last ?? agents().find((a) => a.focused)?.address ?? null;
  }

  // Грубая оценка нужной ширины ряда в px (7 px на символ при text_size 12.5 + поля кнопки).
  // Ряд уже — скиллы прячем за одну кнопку «Skills ▾», открывающую попап со всем списком.
  neededWidth(skills) {
    const button = (s) => 20 + 7 * s.label.length + 4;
    // Разделитель между группами: 1 px линии + промежуток 4 px.
    const separators = skills.filter((s, i) => i > 0 && s.group !== skills[i - 1].group).length;
    return 90 + skills.reduce((sum, s) => sum + button(s), 0) + separators * 5;
  }

  send(snippet, cx) {
    const target = this.target();
    const overlay = props()?.overlay;
    if (!target) {
      notify({ title: "Quick send", body: "Нет активной панели: кликните в терминал агента и попробуйте снова.", level: "warning" });
      return;
    }
    if (overlay) closeOverlay(overlay);
    // Вставка идёт в терминал с фокусом — сначала фокусируем нужный.
    run("pane.focus", { terminal: target });
    // Через буфер обмена, без Enter: прежнее содержимое возвращаем через полсекунды.
    const saved = cx.read_from_clipboard();
    cx.write_to_clipboard(snippet.text);
    run("terminal.paste");
    if (saved !== undefined) cx.timer.after(500, (cx) => cx.write_to_clipboard(saved));
  }

  pill(id) {
    const t = theme();
    return h_flex()
      .id(id)
      .flex_none().h(24).px(10).items_center().rounded(7)
      .border_1().border_color(t.border).bg(t.raised)
      .text_color(t.foreground).cursor_pointer()
      .hover((st) => st.bg(t.hover))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation());
  }

  button(snippet, id) {
    return this.pill(id)
      .tooltip(snippet.hint || snippet.text.trim())
      .on_click((_e, cx) => this.send(snippet, cx))
      .child(snippet.label);
  }

  // Кнопки ряда, между группами — разделитель. В попапе (перенос строк) вместо линии отступ:
  // линия, оставшаяся на краю строки, выглядела бы ошибкой.
  skillButtons(skills, free) {
    const out = [];
    skills.forEach((s, i) => {
      if (i > 0 && s.group !== skills[i - 1].group) {
        const separator = div().flex_none().h(16);
        out.push(free ? separator.w(8) : separator.w(1).bg(theme().border));
      }
      out.push(this.button(s, `sk-${i}`));
    });
    return out;
  }

  render() {
    this.remember();
    const t = theme();
    const target = this.target();
    const free = Boolean(placement()) || Boolean(props()?.overlay);
    const skills = this.skills ?? [];
    const root = free ? v_flex() : h_flex();
    root
      .id("quick-send")
      .w_full()
      .on_size_change((size, cx) => {
        this.size = size;
        cx.notify();
      })
      .py(4)
      .px(10)
      .gap(4)
      .items_center()
      .text_size(12.5);
    // Узкий блок (уже 160 px): кнопки не помещаются, не рисуем.
    if (!free && this.size?.width < 160) return root;

    const chip = () => div().flex_none().px(4).text_color(t.dim)
      .tooltip("Активная панель: сюда вставится команда кнопки")
      .child(target ? `→ ${target}` : "нет активной панели");
    const note = (text) => [div().flex_none().px(4).text_color(t.dim).child(text)];

    let buttons;
    if (this.error) buttons = note(`не прочитал ~/.agents/skills/${config.prefix}*: ${this.error}`);
    else if (this.skills === null) buttons = note("читаю скиллы…");
    else if (skills.length === 0) buttons = note(`скиллы ${config.prefix}* не найдены в ~/.agents/skills`);
    else if (!free && this.size && this.size.width < this.neededWidth(skills)) {
      buttons = [this.pill("qs-skills")
        .tooltip("Ширины ряда не хватило — скиллы в попапе")
        .on_click((_e, _cx) => run("mod.open", { name: "quick-send" }))
        .child(`Skills ▾ ${skills.length}`)];
    } else buttons = this.skillButtons(skills, free);

    if (free) {
      // Попап: ряд с переносом.
      return root.child(h_flex().w_full().flex_wrap().gap(4).items_center().child(chip()).children(buttons));
    }
    return root.child(chip()).children(buttons);
  }
}
