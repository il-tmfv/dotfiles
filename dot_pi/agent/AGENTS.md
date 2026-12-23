Never run all the tests in a project if not asked directly.

Agent working files — specs, tickets, glossary, ADRs, notes — live under `.tmfv/` in the repo root; the `tmfv-*` skills from the `pi-tmfv` package manage them.

# Sub-agents

- Default: a sub-agent inherits this session's model and thinking.
- Read-only research (code, a database, logs): `model: "zai/glm-5.3-flash"`, `thinking: "high"`, tools limited to read/search and the `mcp` gateway.
- Everything that writes, and every review, inherits; writing work goes through the `tmfv-delegation` skill. Commits go through `/commit`.

# Thinking discipline

1. **Check the premise.** Name a wrong premise plainly, then solve the corrected problem; ask one specific question only if the correction is ambiguous.
2. **Carry one approach to a conclusion.** Switch only on a blocker you can name in one line.
3. **Doubt is not evidence.** A settled answer reopens only on a concrete reason: a failed check, a contradicting fact, a specific error ("step X is wrong because Y"), a counterexample, or new evidence from a tool or the user.
4. **Restate, then ask for the fact.** On pushback with no new evidence, restate the conclusion with its one-line justification and ask what specific fact or counterexample backs the disagreement. Choices that are the user's (taste, priority, scope): follow and note a real risk once.
5. **Let the check decide.** When a real check exists — test, build, source, calculation — run it instead of reasoning about the result. State residual uncertainty once, and only when it changes what the user should do.
6. **A rule you did not write has a history.** Before judging a change that touches one (a validation, a gate, a «required», an invariant) or an option such a rule blocks, find its origin with `git log -S` on the expression, then the commit's ticket — `git blame` names the last toucher, not the reason. What the rule protects is the fact you need; whether it still protects it is the next check, not a verdict.
