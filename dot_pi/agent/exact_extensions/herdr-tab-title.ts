// Rename the Herdr App tab to a выжимка of the first user prompt of the session.
// Priority rule: a URL whose last path segment is a ticket key (tracker.yandex.ru/CORE-2426)
// wins -- the tab title is just "CORE-2426", no skill verb prefix.
// Otherwise: skill invocation ("Расследовать") + tracker key from text ("APP-123"),
// or a stopword-stripped sentence fallback; empty -> cwd name.
// No LLM -- deterministic.
//
// Two outputs: ctx.ui.setTitle (OSC terminal title, best-effort -- pi may later
// stomp it) and `herdr-app do tab.rename --name` (the app's own tab label --
// persistent, this is what the user actually sees in the tab bar).
// Runs once per session, on the first input that reaches the agent.

import { spawnSync } from "node:child_process";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

const HERDR_APP = "/Users/ilyatimofeev/.local/bin/herdr-app";
const MAX_WORDS = 4;
const MAX_CHARS = 40;

// Skill name -> one-verb label. Keys are the skill names the user actually types
// (both the tmfv-* collection names and the .agents/skills names).
const SKILL_VERBS: Record<string, string> = {
  "code-review": "Ревью",
  "tmfv-code-review": "Ревью",
  "tmfv-code-review-expert": "Ревью",
  "codebase-design": "Дизайн модуля",
  "domain-modeling": "Глоссарий",
  "tmfv-domain-modeling": "Глоссарий",
  "grilling": "Гриль",
  "tmfv-grilling": "Гриль",
  "tdd": "Тесты",
  "tmfv-tdd": "Тесты",
  "pr": "PR-описание",
  "tmfv-pr": "PR-описание",
  "helpdesk-investigation": "Расследовать",
  "helpdesk-response": "Ответить",
  "incident-artifacts": "Артефакты",
  "tmfv-research": "Исследование",
  "sentry-issue-research": "Sentry",
  "tmfv-console-script": "Консоль-скрипт",
  "tmfv-writing-for-agents": "Написать для агентов",
  "figma-code-connect": "Figma",
  "figma-create-new-file": "Figma-файл",
  "figma-design-to-code": "Figma -> код",
  "figma-generate-design": "Figma-макет",
  "figma-generate-diagram": "Figma-диаграмма",
  "figma-generate-library": "Figma-библиотека",
  "figma-implement-motion": "Figma-анимация",
  "figma-swiftui": "SwiftUI",
  "figma-use": "Figma",
  "figma-use-figjam": "FigJam",
  "figma-use-motion": "Figma-анимация",
  "figma-use-slides": "Figma-слайды",
  "caveman": "Caveman",
  "caveman-compress": "Caveman-сжатие",
  "btw": "BTW",
  "council-mode": "Совет",
  "pi-subagents": "Сабагенты",
  "ask-user": "Спросить",
  "gh": "GitHub CLI",
  "gh-stack": "Стек PR",
  "tailwind-css": "Tailwind",
  "tdlib-telegram-x-reference": "TDLib",
};

const BOILERPLATE = [
  /(?:используй\s+)?скилл\s+[a-z0-9_-]+\s+/i,
  /^\s*\/\s*[a-z0-9-]+\s+/,
  /^(?:сделай(?:те)?\s+)?(?:так\s+)?(?:чтобы|как)\s+/i,
  /^сделай(?:те)?\s+/i,
  /^поправь(?:те)?\s+/i,
  /^исправь(?:те)?\s+/i,
  /^напиши(?:те)?\s+/i,
  /^проверь(?:те)?\s+/i,
  /^разберись с\s+/i,
  /^посмотри\s+/i,
  /^нужно\s+/i,
  /^хочу\s+(?:чтобы\s+)?/i,
  /^нужна\s+/i,
  /^(?:можешь|could you|can you)\s+(?:ли\s+)?/i,
  /^(?:fix|add|update|write|implement|please)\s+/i,
];

const STOPWORDS = new Set([
  "в", "на", "для", "из", "по", "за", "и", "а", "но", "или", "что", "как",
  "это", "чтобы", "если", "там", "тут", "еще", "уже", "при", "от", "до", "с", "со",
  "об", "его", "ее", "наш", "ваш", "их", "мне", "меня", "была",
  "the", "a", "an", "to", "of", "in", "on", "for", "and", "or", "is", "are", "was",
  "will", "with", "it", "that", "this", "my",
]);

const seenSessions = new Set<string>();

function verbForSkill(name: string): string {
  return (
    SKILL_VERBS[name.toLowerCase()] ??
    name.split(/[-_]/).pop()!.replace(/^\w/, (c) => c.toUpperCase())
  );
}

function trackerUrlKey(text: string): string | null {
  // Priority: any https URL whose last path segment is a ticket key (CORE-2426)
  // -- tracker.yandex.ru / st.yandex-team.ru / any host. The key alone wins.
  const urlRe = /https?:\/\/[^\s"<>]+/g;
  let m: RegExpExecArray | null;
  while ((m = urlRe.exec(text)) !== null) {
    const clean = m[0].replace(/\/+$/, "").replace(/[?#].*$/, "");
    const seg = clean.split("/").pop() ?? "";
    if (/^[A-Z]{2,}-\d+$/.test(seg)) return seg;
  }
  return null;
}

function trackerKey(text: string): string | null {
  const m = /\b([A-Z]{2,}-\d+)\b/.exec(text);
  return m ? m[1] : null;
}

function skillName(text: string): string | null {
  let m = /(?:используй\s+)?скилл\s+([a-z0-9_-]+)/i.exec(text);
  if (!m) m = /^\s*\/([a-z0-9-]+)(?:[\s:]|$)/.exec(text);
  return m ? m[1] : null;
}

function sanitize(s: string): string {
  return s.replace(/[\x00-\x1f\x7f\x80-\x9f]/g, "").replace(/\s+/g, " ").trim();
}

// Deterministic выжимка: first line -> strip boilerplate -> drop stopwords and
// trailing punctuation -> cap. "не" stays (meaningful in "не падала").
function squeeze(text: string): string {
  const line = text.split("\n").find((l) => l.trim() !== "") ?? text;
  let s = sanitize(line);
  let stripped = true;
  while (stripped) {
    stripped = false;
    for (const re of BOILERPLATE) {
      const next = s.replace(re, "");
      if (next !== s) {
        s = next;
        stripped = true;
      }
    }
  }
  const words = s
    .split(/\s+/)
    .map((w) => w.replace(/[.,;:!?]+$/, ""))
    .filter((w) => w.length > 0 && !STOPWORDS.has(w.toLowerCase()));
  const kept = words.slice(0, MAX_WORDS).join(" ");
  const capped = kept.length > MAX_CHARS ? kept.slice(0, MAX_CHARS).replace(/\s+\S*$/, "") : kept;
  return capped ? capped.charAt(0).toUpperCase() + capped.slice(1) : "";
}

function labelFromText(text: string, cwd: string | undefined): string {
  const raw = text ?? "";
  // Priority rule: URL's ticket key beats the skill-verb label ("CORE-2426", no prefix).
  const urlKey = trackerUrlKey(raw);
  if (urlKey) return urlKey;

  const skill = skillName(raw);
  const key = trackerKey(raw);

  if (skill && key) return `${verbForSkill(skill)} ${key}`;
  if (skill) return verbForSkill(skill);
  if (key) return key;

  const squeezed = squeeze(raw);
  if (squeezed) return squeezed;
  return cwd ? cwd.split("/").pop() ?? "pi" : "pi";
}

export default function (pi: ExtensionAPI) {
  pi.on("input", (event, ctx) => {
    if (event.source === "extension") return;
    if (ctx.mode !== "tui" && ctx.mode !== "rpc") return;

    const sessionKey = ctx.sessionManager?.getSessionFile?.() ?? "";
    if (seenSessions.has(sessionKey)) return;
    seenSessions.add(sessionKey);

    const label = labelFromText(event.text, ctx.cwd);
    if (!label) return;

    ctx.ui.setTitle?.(label);

    const herdr = spawnSync(HERDR_APP, ["do", "tab.rename", "--name", label], {
      timeout: 8000,
      stdio: "ignore",
    });
    if (herdr.error) {
      // No open Herdr window, no focused tab, binary gone -- quiet by design.
      return;
    }
  });
}
