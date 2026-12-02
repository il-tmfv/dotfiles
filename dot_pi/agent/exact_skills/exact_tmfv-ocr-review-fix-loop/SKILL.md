---
name: tmfv-ocr-review-fix-loop
description: Only when the user asks for it by name. Review-fix rounds with the OpenCodeReview CLI as the per-round detector; the general expert agent only confirms clean rounds. A faster variant of tmfv-review-fix-loop; requires the `ocr` CLI with a configured model provider.
disable-model-invocation: true
---
# OCR Review Fix Loop

`tmfv-review-fix-loop` with the detector axis replaced: the `ocr` CLI (OpenCodeReview, native mode) reviews every round deterministically — guaranteed file coverage, fact-checked comments, exact file:line — and the `tmfv-code-review-expert` sub-agent runs only in round 1 and in any round where OCR returns zero hard findings (a clean candidate). Standards and Spec sub-agents are unchanged. Triage, fixes, tests, and stops follow the parent skill.

One contract change: the loop makes WIP commits on the current branch so OCR's range review sees every fix. At the end, `git reset --soft <BASE>` restores the parent skill's nothing-committed state; the user chooses.

## Requirements and fallback

- `ocr` on PATH with a configured provider (`ocr config provider`, `ocr config model`). Delegation mode is not used here — it skips the OCR pipeline this skill exists for.
- If `command -v ocr` fails, or the round-1 OCR call fails on a missing provider, load `tmfv-review-fix-loop` instead and say which path you took.

## Args

Fixed point: the first argument, default `master`. Round cap: the second argument, default `5` (re-rounds are cheap).

## Setup (once)

1. Pin `BASE=$(git merge-base <fixed-point> HEAD)`, the cap, and the spec source per `tmfv-code-review` step 2. Ask the user at most here; every round reuses the answers.
2. Snapshot the working tree so range review sees it: `git add -A && git commit -m "wip(loop): snapshot before review"`.
3. Run the round-1 OCR pass (round step 1). A failure here triggers the fallback, not the loop.

## Each round

1. **OCR detector pass**: `ocr review --from <fixed-point> --format json --output /tmp/ocr-loop-round-N.json --concurrency 2`. Keep `--concurrency 2`: the default of 8 exceeds the Coding Plan's concurrent-request limit and fails most groups with `429 / 1302`. Each round is a fresh OCR session; repeated rejects are the ping-pong signal. Interrupted session: resume with `ocr session list` + `--resume <id>` on the same command. On a later round's failure: retry once, then log it, keep earlier findings, and continue with sub-agents only.
2. **Map OCR comments** (each carries file, start/end line, severity `critical|high|medium|low`, category, suggestion):
   - **Hard**: severity `critical|high` and category `bug|security|performance`.
   - **Judgement call**: everything else.
3. **Sub-agent reviews**, all with the diff command `git diff $BASE`:
   - `tmfv-code-review` (Standards + Spec): every round, per the parent skill.
   - `tmfv-code-review-expert`: round 1 and every clean candidate — a round where OCR produced zero hard findings. Same dispatch as the parent skill: steps 2–6 of that skill, report returned, step 7 skipped.
4. **Triage**: merge all findings into the parent skill's two buckets; the same issue flagged by several reviewers counts once (same file, ranges overlapping within ±5 lines, or the same root cause).
5. **Fix** every hard finding (OCR's `existing_code`/`suggestion_code` give exact anchors), run the tests covering the touched files, then `git add -A && git commit -m "wip(loop): round N fixes"`. Done when every hard finding is fixed or rejected, those tests are green, and the WIP commit exists.
6. **Log the round**: each finding fixed (file:line, one line, source OCR / expert / Standards / Spec), each rejected (with reasoning), each judgement call, and the OCR coverage statement from `review_status` and `manifest.coverage` — a zero exit code or empty `comments` does not prove coverage.

## Reject ledger

Deterministic OCR re-raises rejected findings every round. Keep a ledger: file + line range + category + one-line reason per rejected finding. An incoming finding matching a ledger entry (same file, overlapping range within ±5 lines, same category) is auto-rejected as `ledger #N` and does not trip ping-pong. Ping-pong fires only when a **fixed** finding returns, or a rejected one returns with a different category or a non-overlapping anchor. Leave the code as it is and report both sides.

## Stop

Stop at the first of these and say which one fired:

- **Clean**: OCR returned zero hard findings and the expert sub-agent, run this round as the clean candidate, confirmed zero hard findings.
- **Cap**: the round cap is reached.
- **Ping-pong**: per the ledger rule above.
- **Red**: tests stay red after two fix attempts. Leave the code in its last state and report the failing test with its first error line.

## End state

Everything sits in WIP commits on the current branch. Offer the user:

- `git reset --soft <BASE>` — restores the parent skill's uncommitted state; the user commits. Suggest this by default.
- Keep or squash the WIP commits instead.

## Report

1. The stop reason, hard findings per round (e.g. `5 → 2 → 0`), and the split OCR vs sub-agents.
2. Fixed, grouped by round: file:line, source review, one line each.
3. Rejected and ledger items with reasoning; ping-pong items with both sides.
4. OCR coverage statement for the final round.
5. Judgement calls from the final round, ranked by impact, so the user can pick which to take.
