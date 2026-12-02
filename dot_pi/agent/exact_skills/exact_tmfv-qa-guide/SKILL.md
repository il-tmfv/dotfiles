---
name: tmfv-qa-guide
description: Only when the user asks for it by name. Руководство для ручного QA на русском языке на основе связанных PR и артефактов задачи из .tmfv/, сохраняется в .tmfv/qa/.
disable-model-invocation: true
---

The deliverable is a file a human tester follows on a ready environment: what the feature does, how to reach it, and the **риск-зоны** — the places the app can break that deserve the closest look. All prose in Russian; code identifiers, file paths, and flag names stay as-is.

The tester already has a working environment, so the instruction covers testing only — branch checkout, deploy, and credentials stay out. The tester has no copy of `.tmfv/` (it is gitignored): a fact, a snippet, or a scenario the tester needs from a spec, a note, or a script under it is written into the instruction itself, without the `.tmfv/` path it came from.

## Steps

1. **Collect inputs.** Take the PR links from the request; ask for them if absent. Fetch every PR (`gh pr view` / `gh pr diff`, or the github MCP): title, body, diff. Identify the task key (tracker key, e.g. `core-2401`) from the PR body or branch name; ask if ambiguous.
   Done when every PR is fetched and the task key is known.

2. **Load task context.** Read the `.tmfv/` artifacts under this task key — spec in `.tmfv/specs/`, tickets in `.tmfv/tickets/`, notes in `.tmfv/notes/` — plus `.tmfv/GLOSSARY.md` for domain terms. The PR diffs are the source of truth for what shipped; the artifacts explain intent.
   Done when you can state, each traced to a PR or artifact: what changed, the user-visible entry points, and every setting or flag involved.

3. **Hunt риск-зоны.** Walk the diffs asking where this change breaks the app: error paths, old or empty data, migration and rollout order, background jobs, caches, permissions, mobile/responsive, concurrent updates, shared code touching neighbors. For each: where (screen, endpoint, or file) and what the failure looks like to a user.
   Done when every риск-зона names a location and an observable symptom.

4. **Check the gate.** Establish whether the feature is closed behind a feature flag, system setting, admin config, or rollout percentage — search the diffs and config for flag names. For a gated feature record the exact name, how to enable it, and what users see while it is off.
   Done when the instruction can state the gate explicitly, or state plainly that the feature is ungated.

5. **Harvest what development already knows.** The diffs cannot show it; the spec's `Implementation Decisions`, `Testing Decisions`, `Out of Scope`, `Further Notes`, the task's notes (probe, research, `*-manual-qa.md`), an ADR the spec cites, and the PR body or the note under `.tmfv/pr/` can. Sort what they hold into the three parts of «Что известно со стороны разработки» in the template: **Проверено разработчиком** — run by hand already: when, which stand, which data, with what result; **By design — не баг** — deliberate though it reads as a defect, out of scope included: what the tester sees, one line on why it stands; **Не проверено и открыто** — run by nobody, shown only by a release or with the developer present, or a question the artifacts left open. A scenario the developer wrote for a human tester that nobody has run is copied whole — prerequisites, steps, expectations, SQL, LogQL, only heading depth bends to fit — and gets no second copy rewritten from the diff.
   Done when every part holds its items or states plainly that it has none.

6. **Write `.tmfv/qa/<task>-<slug>.md`** in Russian from the template below; reuse the spec's slug when one exists.
   Done when the file exists, every section is filled, «Риск-зоны» is never empty, and the file names no `.tmfv/` path.

## Template

```markdown
# <task-key>: <название фичи>

## Что изменилось
<1–3 абзаца по PR: что фича делает теперь; перечислить входящие PR>

## Как попасть к фиче
<экраны, меню, URL, роли — путь тестировщика к фиче>

## Feature toggle / системная настройка
<если закрыта: точное имя флага/настройки, как включить, что видно при выключенном>
<если нет: «Фича не закрыта флагом — доступна сразу»>

## Основной сценарий
<happy path по шагам: что нажать, что должно получиться>

## Что известно со стороны разработки
<нужные тестировщику факты из спеки и заметок разработчика, выписанные сюда: у тестировщика нет к ним доступа; в каждом пункте либо факты, либо прямое «нет»>

### Проверено разработчиком
<что уже прогнано руками: когда, на каком стенде, на каких данных, с каким результатом>

### By design — не баг
<намеренное поведение и принятые компромиссы, которые выглядят как дефект, включая то, что вне скоупа: что увидит тестировщик и одной строкой почему так>

### Не проверено и открыто
<что никто не гонял; что видно только после релиза или вместе с разработчиком; вопросы без ответа; готовые сценарии разработчика — целиком: подготовка, шаги, ожидание, SQL, LogQL>

## Риск-зоны — смотреть внимательно
<для каждой: где (экран/эндпоинт/файл), что может сломаться, как это выглядит у пользователя>

## Краевые случаи
<старые данные, пустые значения, ошибки, конкурентность>

## Регресс рядом
<смежная функциональность, затронутая общим кодом>
```
