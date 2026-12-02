---
name: tmfv-implement
description: Only when the user asks for it by name. Implement a piece of work from a spec or ticket in .tmfv/. Runs only the tests covering the touched files and never commits — the user commits manually.
disable-model-invocation: true
---
Implement the work described by the user in the spec or tickets.

Specs and tickets are local markdown under `.tmfv/` in the repo root (`.tmfv/specs/`, `.tmfv/tickets/`). If the user passes a ticket reference, read it from there and state its title before starting. If the reference is ambiguous, ask.

Load `tmfv-tdd` where possible, at pre-agreed seams — through the harness's skill mechanism, or by reading `../tmfv-tdd/SKILL.md` and following it.

Run typechecking regularly and the tests covering the files you touched. Do NOT run the full test suite unless the user asks for it.

Once done, load `tmfv-code-review` to review the work.

Do NOT commit. Leave the changes in the working tree; the user commits manually.
