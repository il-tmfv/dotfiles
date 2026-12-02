---
name: tmfv-review-fix-loop
description: Only when the user asks for it by name. Review and fix the current branch in rounds until reviewers return zero hard findings, then hand leftover judgement calls to the user. Nothing is committed.
disable-model-invocation: true
---
# Review Fix Loop

Fixed point: the first argument, default `master`. Round cap: the second argument, default `3`.

Each round runs two reviews side by side.

Sub-agents here are **capabilities**, not type names: dispatch each through the harness's sub-agent mechanism, with the type picked by what it may do and a fresh context window. A harness without sub-agents: run that step inline as its own pass, and say so. Both reviewers are **read-only**; where the harness has a parallel-dispatch mechanism, use it for both in one call; otherwise one after the other. Each reviewer loads its skill — through the harness's skill mechanism, or by reading `../<name>/SKILL.md`:

- `tmfv-code-review` means the two-axis Standards + Spec review defined in the `tmfv-code-review` skill, whose steps the reviewer follows. A review command built into the harness is a different tool.
- `tmfv-code-review-expert` means the bug, security, and reliability review defined in the `tmfv-code-review-expert` skill, whose steps the reviewer follows.

Runs review → fix → review in **rounds**. A round ends when its hard findings are fixed and tests are green. The loop ends **clean** when a round's reviews return zero hard findings.

Reviewers always find something, so "zero findings" is never the target. The loop converges on hard findings only; judgement calls are the user's.

## Triage

Sort every finding from a round into one of two buckets. When several reviewers flag the same issue, it counts once.

- **Hard finding** (fix it): from `tmfv-code-review`, a Standards breach of a documented repo rule, a Spec requirement that is missing or partial, or a Spec requirement implemented wrongly. From `tmfv-code-review-expert`, every P0 and P1.
- **Judgement call** (report it): from `tmfv-code-review`, every baseline smell, Spec scope creep (it may be intentional), and anything the reviewer itself labels a judgement call. From `tmfv-code-review-expert`, every P2 and P3, plus removal candidates.

A hard finding you believe is a false positive becomes **rejected**: skip it, write one line of reasoning, and it counts as resolved for this round.

## Setup (once)

1. Pin the fixed point. Compute `BASE=$(git merge-base <fixed-point> HEAD)`.
2. Pin the round cap.
3. Resolve the spec source per `tmfv-code-review` step 2 (`.tmfv/` first, then legacy locations). Ask the user at most here; every round reuses the answer.

## Each round

1. Run `git add -N` on untracked files the branch created, so they appear in the diff.
2. Launch both reviews, in parallel through the harness's parallel-dispatch mechanism where it has one, all with the diff command `git diff $BASE` (merge-base against the working tree, so uncommitted fixes from earlier rounds are reviewed). Give reviewers only what their skill prescribes plus this diff command, and nothing from earlier rounds; a fresh reviewer is the point.
   - `tmfv-code-review`: run its two sub-agents with this diff command.
   - `tmfv-code-review-expert`: one sub-agent told to load that skill and follow steps 2–6 on this diff. The diff command replaces its step 1 git commands; it may still grep for related modules. It returns its step 6 report and stops there, skipping step 7.
3. Triage the findings.
4. Fix every hard finding, then run the tests covering the touched files. Done when every hard finding is fixed or rejected, and those tests are green.
5. Log the round: each finding fixed (file:line, one line), each rejected (with reasoning), each judgement call.

## Stop

Stop at the first of these and say which one fired:

- **Clean**: the round's reviews returned zero hard findings.
- **Cap**: the round cap is reached.
- **Ping-pong**: a finding fixed or rejected in an earlier round comes back. Leave the code as it is and report both sides.
- **Red**: tests stay red after two fix attempts. Leave the code in its last state and report the failing test with its first error line.

Everything stays uncommitted; the user commits.

## Report

1. The stop reason, plus hard findings fixed per round (e.g. `5 → 2 → 0`).
2. Fixed, grouped by round: file:line, source review, and one line each.
3. Rejected and ping-pong items, with reasoning.
4. Judgement calls from the final round, ranked by impact, so the user can pick which to take.
