---
name: tmfv-to-tickets
description: Only when the user asks for it by name. Break a plan, spec, or the current conversation into a set of tracer-bullet tickets, each declaring its blocking edges, written to the local .tmfv/ tracker. Local tracker only, never external.
disable-model-invocation: true
---
# To Tickets

Break a plan, spec, or conversation into a set of **tickets**: tracer-bullet vertical slices, each declaring the tickets that **block** it.

The issue tracker is local markdown under `.tmfv/` in the repo root — hardcoded, no setup, no external tracker is ever used. Tickets go to `.tmfv/tickets/<task>-<feature-slug>/`, one file per ticket: the **task number** — the tracker key this work belongs to, e.g. `core-2401` — always leads the directory name.

## Process

### 1. Gather context

Work from whatever is already in the conversation context. If the user passes a reference (a spec path) as an argument, fetch it and read its full body. Resolve the task number from the conversation or from the spec filename's leading prefix; if neither has it, ask the user — the prefix is mandatory, never write tickets without it.

### 2. Explore the codebase (optional)

If you have not already explored the codebase, do so to understand the current state of the code. Ticket titles and descriptions should use the project's domain glossary vocabulary (`.tmfv/GLOSSARY.md`), and respect ADRs in `.tmfv/adr/` in the area you're touching.

Look for opportunities to prefactor the code to make the implementation easier. "Make the change easy, then make the easy change."

### 3. Draft vertical slices

Break the work into **tracer bullet** tickets.

<vertical-slice-rules>

- Each slice cuts a narrow but COMPLETE path through every layer (schema, API, UI, tests): vertical, NOT a horizontal slice of one layer
- A completed slice is demoable or verifiable on its own
- Each slice is sized to fit in a single fresh context window
- Any prefactoring should be done first

</vertical-slice-rules>

Give each ticket its **blocking edges**: the other tickets that must complete before it can start. A ticket with no blockers can start immediately.

**Wide refactors are the exception to vertical slicing.** A **wide refactor** is one mechanical change (rename a column, retype a shared symbol) whose **blast radius** fans across the whole codebase, so a single edit breaks thousands of call sites at once and no vertical slice can land green. Don't force it into a tracer bullet; sequence it as **expand–contract**. First expand: add the new form beside the old so nothing breaks. Then migrate the call sites over in batches sized by blast radius (per package, per directory), each batch its own ticket blocked by the expand, keeping CI green batch to batch because the old form still exists. Finally contract: delete the old form once no caller remains, in a ticket blocked by every migrate batch. When even the batches can't stay green alone, keep the sequence but let them share an integration branch that all block a final integrate-and-verify ticket; green is promised only there.

### 4. Quiz the user

Present the proposed breakdown as a numbered list. For each ticket, show:

- **Title**: short descriptive name
- **Blocked by**: which other tickets (if any) must complete first
- **What it delivers**: the end-to-end behaviour this ticket makes work

Ask the user:

- Does the granularity feel right? (too coarse / too fine)
- Are the blocking edges correct: does each ticket only depend on tickets that genuinely gate it?
- Should any tickets be merged or split further?

Iterate until the user approves the breakdown.

### 5. Publish the tickets

Write the approved tickets to `.tmfv/tickets/<task>-<feature-slug>/`, one file per ticket, numbered from `01` in dependency order (blockers first). Each file's "Blocked by" lists the numbers/titles it depends on. Use the per-ticket file template below: one ticket per file, never a single combined file.

Work the **frontier**: any ticket whose blockers are all done. For a purely linear chain that means top to bottom.

Do NOT modify the spec file.

<local-ticket-template>

# <NN>: <Ticket title>

**What to build:** the end-to-end behaviour this ticket makes work, from the user's perspective, not a layer-by-layer implementation list.

**Boundaries:** the modules / directories / test files this ticket touches, what stays untouched, and what is explicitly out of scope.

**Blocked by:** the numbers/titles of the tickets that gate this one, or "None (can start immediately)".

**Status:** ready-for-agent

- [ ] Acceptance criterion 1
- [ ] Acceptance criterion 2

</local-ticket-template>

Tickets are consumed by a fresh-context implementer — a subagent dispatched per ticket with no conversation memory — so write each ticket for that reader:

- **Anchors, not snippets.** Anchor **Boundaries** and acceptance criteria to concrete names — modules, functions, test files (`Services.Max.Sender`, `test/services/max/sender_test.exs`) — so a fresh context never navigates by guesswork; the ticket is consumed immediately, so staleness costs nothing here. Code snippets stay out: they go stale fast. Exception: if a prototype produced a snippet that encodes a decision more precisely than prose can (state machine, reducer, schema, type shape), inline it and note briefly that it came from a prototype. Trim to the decision-rich parts, not a working demo, just the important bits.
- **Boundaries are a contract, not steps.** The field states the blast radius — what this ticket may touch, what stays untouched, what is explicitly out of scope — so the reviewer can hold the diff against a named border. Implementation steps stay out of the ticket.
- **Resolve every relative reference.** "Like it works today", "as with the other types" mean nothing to a fresh context: rewrite each into the concrete current behaviour with its anchor ("an empty lookup sets dispatch status 58, in `Dispatch.StatusSetter`"), or drop the reference.
