---
name: tmfv-add-skill
description: Use when the user says "add a skill", "create a skill", "vendor a skill into the collection", or wants a new `tmfv-` skill. Creates the skill in the user skills directory (~/.pi/agent/skills) from inputs the user provides.
---

The collection lives in `~/.pi/agent/skills/` regardless of the current working directory; Pi discovers it in every session. Skills live in `tmfv-<base>/SKILL.md`; every name carries the `tmfv-` prefix.

Every skill in the collection is **harness-agnostic**: one file, run by any harness. What stays hardcoded is the collection's own contract: `.tmfv/` in the repo root for every artifact the skill writes, the `tmfv-` prefix, the artifact names.

Write the skill following the reference in `tmfv-writing-for-agents` (pointers, hierarchy, completion criteria), pick the invocation mode per its `SKILL-MECHANICS.md`, and keep it portable per its *Harness portability* rules.

## Steps

1. **Collect inputs.** From the user's request, and only asking for what is missing:
   - base name (strip/add `tmfv-` so the final name is `tmfv-<base>`)
   - what the skill does (purpose, one line)
   - trigger branches: distinct cases where the agent should fire it
   - body: steps and/or reference; for a vendored skill, the source URL
   - invocation: model-invoked (default) or user-invoked
   - artifacts: every file the skill writes, with its `.tmfv/` path and name; "none" for a skill that writes nothing

   Done when all six are known.

2. **Write the skill.** Create `~/.pi/agent/skills/tmfv-<base>/SKILL.md` with frontmatter per `SKILL-MECHANICS.md`: `name: tmfv-<base>`, and a `description` that is model-facing with the trigger branches first (model-invoked), or human-facing and one line (user-invoked). In the body, each step names the **capability** it needs — a sub-agent by what it may do, a structured question, another skill to load — and a harness-dependent step carries its fallback in the same breath. Vendor source material with overrides baked in and its harness specifics translated to capabilities: a tool name or sub-agent type from the source is rewritten, never copied. Don't fork behavior per repo or per harness. Extra reference goes in sibling files, linked with relative paths.

   Done when the file exists and its body follows `tmfv-writing-for-agents` and `SKILL-MECHANICS.md`.

3. **Verify.** Name is unique across `~/.pi/agent/skills/`; frontmatter YAML parses; `name` matches the directory; relative links resolve; the body names no tool, sub-agent type, tool parameter or harness command (`ask_user`, `agent: "worker"`, `AskUserQuestion`, `/reload` are the usual leftovers) — each one becomes a capability with its fallback; the harness you are running in lists the skill (reload the session first when it caches skills).

   Done when all checks pass.

4. **Report.** Print the created path and one line on what the skill does. The directory is synced with the rest of `~/.pi/agent`; no separate commit step.

   Done when the user has the path.
