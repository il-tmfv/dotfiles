---
name: tmfv-implement-spec
description: Only when the user asks for it by name. Implement the result of tmfv-to-spec and tmfv-to-tickets in code — one implementer subagent per ticket, one after the other, on a single integration branch in the main checkout.
disable-model-invocation: true
---
# Implement Spec

You have been provided a spec in `.tmfv/specs/` with its tickets in `.tmfv/tickets/<feature>/`. The tracker is local markdown under `.tmfv/` in the repo root — hardcoded, no setup, never external.

The goal is the entire spec implemented on a single **integration branch**, with every ticket resolved in the local tracker (boxes ticked, `Status: done`).

The tickets are a **task graph**: each declares the tickets that **block** it.

Sub-agents here are **capabilities**, not type names: dispatch each through the harness's sub-agent mechanism, with the type picked by what it may do and a fresh context window. A harness without sub-agents: run that step inline as its own pass, and say so. Two roles: an **explorer** (read-only) and an **implementer** (full tools) — the list of types differs per harness, and an unknown name is rejected outright.

A skill named in backticks is **loaded** by whoever the step gives it to: through the harness's skill mechanism, or by reading `../<name>/SKILL.md` and following it.

Communication to and from subagents should be sparse. Communicate primarily through **context pointers**: to the spec, tickets, research notes, and previous commits. Don't duplicate information already available via pointers.

**One thing at a time.** All work happens in the main checkout, on the integration branch. One sub-agent runs at a time: the next is dispatched only after the previous one has reported, and between reports the lead only verifies and dispatches.

## Local rules (hardcoded)

- **Affected tests only.** Never run the full test suite unless the user asks; run the tests covering the touched files.

## Steps

1. Read the spec and tickets to understand the task graph.

2. (optional) Dispatch an **explorer** sub-agent (read-only) for any exploration the tickets require — relevant codebase files or external documentation — and wait for its report before the first implementer. It saves its markdown notes to `.tmfv/notes/<spec basename>/` (the spec filename without `.md`, e.g. `core-2401-push-limit`).

3. Create the integration branch in the main checkout, on a clean tree. When the tree is dirty, ask the user what to do with the changes first.

4. Run the tickets as a **queue**: next is always the lowest-numbered ticket whose blockers are all done (for a linear chain, top to bottom). Each ticket gets one **implementer** sub-agent (full tools); wait for its report before dispatching the next. Tell each implementer to:
   - work in the main checkout, on the integration branch, and commit there, leaving a clean tree for the next ticket;
   - start from `.tmfv/notes/<spec basename>/` when it has files;
   - load `tmfv-tdd` to build the ticket, running only the tests covering the touched files;
   - resolve the ticket itself: tick the acceptance-criteria boxes, write a `## Comments` entry in the tracker's language, set `Status: done`;
   - end its report with its commits and the test command it ran, with the result;
   - stop and report when the ticket needs a decision it cannot make.

   The queue advances only on a **green report**: a clean tree, the ticket at `Status: done`, the reported test command passed. Otherwise send the gap back to the same implementer — where the harness keeps a finished sub-agent resumable, resume it; otherwise dispatch a fresh one with the gap in its brief. When the gap survives a second round, or is a decision, take it to the user: through the harness's structured question tool, or numbered markdown questions in chat.

5. Once all tickets are done, load `tmfv-code-review` and review the integration branch. Fix all issues it raises in a single **implementer** sub-agent, with the same rules as in step 4: commits on the integration branch, affected tests, a green report.

6. Report the integration branch.
