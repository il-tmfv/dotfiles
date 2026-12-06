---
name: tmfv-research
description: Investigate a question against high-trust primary sources and capture the findings as a Markdown file in .tmfv/notes/. Use when the user wants a topic researched, docs or API facts gathered, or reading legwork delegated to a background agent.
---
Dispatch a **background sub-agent** to do the research, so you keep working while it reads: through the harness's sub-agent mechanism, with a fresh context window, and the type picked by what the job needs — web access and a write to the notes file. A harness without background sub-agents: run the research as a foreground sub-agent, or do it inline before continuing, and say which.

Before launching, resolve the **task number** — the tracker key this research belongs to, e.g. `core-2401` — from the conversation: a tracker key or a tracker link (`CORE-2401` → `core-2401`). If none is in context, ask the user; the prefix is mandatory, never start the research without it.

When the question concerns this codebase (an integration, a migration, a choice between options for this repo), the brief names the files and directories that matter, so the note is grounded in the repo and not only in the sources.

Its job:

1. Investigate the question against **primary sources** (official docs, source code, specs, first-party APIs), not a secondary write-up of them. Follow every claim back to the source that owns it.
2. Write the findings to a single Markdown file, citing each claim's source.
3. Save it to `.tmfv/notes/<task>-<topic-slug>-research.md` in the repo root — hardcoded, no setup (`.tmfv/` is gitignored globally); the task number always leads the name. Manual QA checklists and other one-off investigation notes live in the same directory; exploration notes for a feature live in `.tmfv/notes/<feature-slug>/`.
