---
name: tmfv-handoff
description: Only when the user asks for it by name. Compact the current conversation into a handoff document for another agent to pick up, saved to .tmfv/handoffs/.
disable-model-invocation: true
---
Write a handoff document summarising the current conversation so a fresh agent can continue the work.

Save it to `.tmfv/handoffs/<YYYY-MM-DD>-<slug>.md` in the repo root — hardcoded, no setup (`.tmfv/` is gitignored globally). Use today's date and a short slug for the work's topic. The handoff stays with the project instead of the OS temp dir, so it survives reboots and is findable later.

Include a "suggested skills" section in the document, naming which skills the next agent should load.

Do not duplicate content already captured in other artifacts (specs, plans, ADRs, issues, commits, diffs). Reference them by path or URL instead.

Redact any sensitive information, such as API keys, passwords, or personally identifiable information.

If the user passed arguments, treat them as a description of what the next session will focus on and tailor the doc accordingly.
