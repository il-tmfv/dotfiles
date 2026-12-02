# Skill mechanics

The skill-specific branch of [`SKILL.md`](SKILL.md): what changes when the document is a skill (frontmatter, the invocation choice, router skills, and the harness-agnostic rules every skill in this package follows). Everything else about writing it is the universal reference in `SKILL.md`.

In this package every skill name carries the `tmfv-` prefix, so nothing collides with other sources.

## Invocation

Two choices, trading the two loads:

- A **model-invoked** skill keeps a `description`, so the agent can fire it autonomously, and other skills can reach it. You can still type its name: model-invocation always _includes_ user reach; a description only ever adds agent discovery, never removes the human's. The description is the skill's top-level context pointer, forced to stay loaded at all times: permanent context load in exchange for discoverability. A model-invoked skill whose content is all reference is also one home for shared reference: another skill can invoke it, so reference needed by several skills lives in one place. Mechanics: write a model-facing description carrying the trigger branches (the pointer-writing rules in `SKILL.md` apply in full), trigger wording first.
- A **user-invoked** skill strips the description from the agent's reach: only the human typing its name can invoke it, and no other skill can. Zero context load, but it spends cognitive load: you are the index that must remember it exists. Mechanics: both lines under *Frontmatter across harnesses*; the `description` becomes human-facing: a one-line summary, trigger lists stripped.

Pick model-invocation only when the agent must reach the skill on its own, or another skill must. If it only ever fires by hand, make it user-invoked and pay no context load.

Shared reference that two user-invoked skills both need can live in neither: with no descriptions, neither can fire the other. Push it to a plain file outside the skill system: external reference any skill can point at.

## Frontmatter across harnesses

Every harness reads `name` and `description`. Whether the model sees the description of a user-invoked skill is decided per harness, so a user-invoked skill carries both mechanisms:

- `disable-model-invocation: true` — the key pi and Claude Code honor. A harness without the key ignores it and still loads the skill.
- A description opening with `Only when the user asks for it by name.` — the guard that holds where the key is ignored (ZCode, for one) and when the file is read as a plain document. Where the key is honored the model never sees the description, so the sentence costs nothing there.

A harness may cut the description short where it lists skills (ZCode: 250 characters), so the trigger wording sits first and the detail after it.

## Harness portability

A skill in this package is one file for every harness: pi, ZCode, Claude Code, or an agent reading it as a plain document. Two rules keep it so:

- **Name the capability; the agent picks the tool.** A step says what it needs — a fresh-context sub-agent, read-only or with full tools; a question put to the user with options; another skill loaded — and the agent maps it to whatever its harness provides. Tool names (`ask_user`, `Task`), sub-agent type names (`worker`, `reviewer`, `Explore`), tool parameters (`workflow: "parallel"`) and harness commands (`/reload`) stay out of the skill: the next harness renames or lacks them, and a step written around one ends there.
- **Every harness-dependent step carries its fallback.** One sentence, in the step itself, for the harness with no such mechanism. A capability without a fallback is a step that quietly ends.

The three capabilities, with the wording to keep verbatim so every skill reads the same:

| Capability | Wording in the step | Fallback |
|---|---|---|
| Another skill | **load `tmfv-<name>`** | read `../tmfv-<name>/SKILL.md` (a sibling directory of the running skill) and follow it |
| Sub-agent | **dispatch a sub-agent** — *read-only* (reviews, exploration), *full tools* (implementation, merges), *in the background* where the step says so; several at once — *where the harness has a parallel-dispatch mechanism, use it for all of them in one call; otherwise one after the other* | run that step inline as its own pass, and say so |
| Question to the user | **ask through the harness's structured question tool** | numbered markdown questions in chat, each with its recommended answer |

A skill that runs reviews or implementation through sub-agents opens with the rule in full, then adds its roles:

> Sub-agents here are **capabilities**, not type names: dispatch each through the harness's sub-agent mechanism, with the type picked by what it may do and a fresh context window. A harness without sub-agents: run that step inline as its own pass, and say so.

What stays hardcoded is the package's own contract, the same in every harness: `.tmfv/` in the repo root for every artifact, the `tmfv-` prefix, the artifact names, and the language of each report.

Before saving a skill, search it for a tool name, sub-agent type, tool parameter or slash command — anything in backticks or quotes that is neither a shell command nor a path. Each hit is a capability waiting to be named.

## Splitting by invocation

The invocation cut of splitting (the sequence cut lives in `SKILL.md`): split off a model-invoked skill when you have a distinct leading word that should trigger it on its own (a trigger word you actually use in your prompts), or another skill must reach it. You pay context load for the new always-loaded description, so that independent reach has to be worth it.

## Router skills

When user-invoked skills multiply past what you can remember, that piled-up cognitive load is cured by a **router skill**: one user-invoked skill that names the others and when to reach for each, so the human has one skill to remember instead of many. It can only hint, never fire them: user-invoked skills are out of the agent's reach, so nothing but the human fires them.
