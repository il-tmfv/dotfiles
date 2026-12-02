---
name: tmfv-implement-spec
description: Only when the user asks for it by name. Implement the result of tmfv-to-spec and tmfv-to-tickets in code. Implementer subagents in worktrees, inline merges in the main checkout, hook-safe git, per-implementer test ports.
disable-model-invocation: true
---
# Implement Spec

You have been provided a spec in `.tmfv/specs/` with its tickets in `.tmfv/tickets/<feature>/`. The tracker is local markdown under `.tmfv/` in the repo root — hardcoded, no setup, never external.

The goal is the entire spec implemented on a single **integration branch**, with every ticket resolved in the local tracker (boxes ticked, `Status: done`).

The tickets are not a list of steps. They are a **task graph** with blocking relationships between them. This means there is always a **frontier** of tickets which are ready to be grabbed.

Sub-agents here are **capabilities**, not type names: dispatch each through the harness's sub-agent mechanism, with the type picked by what it may do and a fresh context window. A harness without sub-agents: run that step inline as its own pass, and say so. Three roles: an **implementer** (full tools, its own worktree), an **explorer** (read-only), a **merger** (full tools) — the list of types differs per harness, and an unknown name is rejected outright.

A skill named in backticks is **loaded** by whoever the step gives it to: through the harness's skill mechanism, or by reading `../<name>/SKILL.md` and following it.

Communication to and from subagents should be sparse. Communicate primarily through **context pointers**: to the spec, tickets, research notes, and previous commits. Don't duplicate information already available via pointers.

**Implementer subagents** run in the background for maximum concurrency.

## Local rules (hardcoded)

- **Git hooks block `git reset --hard` and `git stash drop`.** Put a branch on the right base with `git checkout -B <branch> <base>` on a clean tree; keep trees clean with commits, never stash.
- **Affected tests only.** Never run the full test suite unless the user asks; run the tests covering the touched files.
- **A worktree cannot write to the gitignored `.tmfv/` of the main checkout.** Implementers report ticket updates as text; the lead applies them after merging.

## Steps

1. Read the spec and tickets to understand the task graph.

2. (optional) Use an **explorer** subagent to conduct any exploration required by the tickets - relevant codebase files or external documentation. It saves its markdown notes to `.tmfv/notes/<spec basename>/` (the spec filename without `.md`, e.g. `core-2401-push-limit`) in the MAIN checkout (gitignored; reachable from every worktree by absolute path). Tell it to write each notes file the moment its topic is done, so implementers started mid-exploration find partial notes. Tell implementers to use the notes directory when it has files, and to read primary sources themselves when it is empty.

3. Create the integration branch.

4. Use **implementer subagents** to implement each ticket, each in its own worktree on its own branch. Give **every** implementer its own worktree, including single one-child calls: an implementer running in the main checkout switches the user's checked-out branch and compiles its env (ports) into the shared `_build`, breaking the lead's own test runs. Where the harness has worktree isolation for sub-agents, turn it on; where it has none, tell the implementer to create the worktree itself (`git worktree add <path> -b <ticket-branch> <integration-branch>`) and run everything inside it. Tell each implementer to:
   - base its branch on the integration branch tip with `git checkout -B <ticket-branch> <integration-branch>` on a clean tree (a hook blocks `git reset --hard`);
   - keep the tree clean with commits, never `git stash` (a hook blocks `stash drop`);
   - copy gitignored build artefacts (`deps/`, `_build`, `node_modules`) from the main checkout when the worktree lacks them;
   - load `tmfv-tdd` to build the ticket, running only the tests covering the touched files;
   - merge the integration branch tip into its own branch before reporting done;
   - end its report with the **ticket update**: acceptance-criteria boxes to tick and `## Comments` text in the tracker's language.

   Before spawning implementers that will run tests in parallel, find the env vars the test config reads for listener ports (e.g. pushsms_api `config/test.exs`: `TELEMETRY_METRICS_PORT_TEST`, `MESSAGE_CENTER_PORT_TEST` — parallel runs collide with `:eaddrinuse` otherwise) and give each implementer its own values to export in every test command. Your own post-merge runs keep the defaults.

5. When an implementer reports done, merge its branch yourself, in the main checkout, one merge at a time: `git merge --ff-only <ticket-branch>`, falling back to `git merge --no-edit <ticket-branch>`. Run the repo's check command after each merge (tests/typecheck for the touched area). Dispatch a **merger** subagent only when a merge stops on a conflict or the checks go red.

6. After a merge lands, apply the implementer's ticket update in `.tmfv/tickets/`: tick the boxes, add the comment, set `Status: done`.

7. If the merge changes the **frontier** of available tickets, kick off more **implementer subagents** to work on the new tickets. This allows for maximum concurrency.

8. Once all tickets are complete, load `tmfv-code-review` and review the integration branch. Fix all issues raised by the code review in a single **implementer subagent** (same role, worktree and background rules as in step 4).

9. Report the integration branch. Clean up all **implementer subagent** worktrees.
