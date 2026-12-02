---
name: tmfv-console-script
description: Use when the user asks for a script/snippet for rails console or iex, a one-off data fix/backfill/cleanup to run by hand, or reports code that broke when pasted into a console. Writes Ruby/Elixir console scripts — code meant to be pasted into a Rails console (IRB or Pry) or an IEx console, saved to .tmfv/scripts/ — with paste-safe syntax, dry run, rollback, idempotent scope and batching.
---

A **console script** is code the user pastes whole into a running app's REPL — `bin/rails console` (IRB, or Pry with `pry-rails`) or IEx (`iex -S mix`, the `mix phx.server` shell, a remote `bin/app remote`) — and it has to clear two bars:

- **Paste-safe**: the REPL evaluates line by line, so every line boundary must be one the parser agrees with. Each console breaks on its own constructs; those rules live in the file for that console.
- **Safe to run**: the script changes exactly the rows it showed, can be pasted twice, and proves what it did.

The user never edits a script by hand: the saved file is the whole script, and the flip from dry run to real run is a new copy made by the agent.

## Steps

1. **Pin the target.** From the request: the console (Rails IRB/Pry or IEx; local or remote), the environment (development or production), and what done means (which rows, which values). Ask only when the environment is unknown and the script writes data. A script that needs `class`/`module`, `def`/`defmodule`, a struct, several helpers, a test, or a re-run after deploy is a **file script** instead — saved to the same `.tmfv/scripts/` directory and run with `bin/rails runner <path>` or `mix run <path>` — say so and write the file.
   Done when the reply names the console and environment the script is written for, or the file script exists.

2. **Read the real schema.** Open the models/schemas and migrations the script touches: column names and types, associations, enum values, changeset validations, callbacks, and which write method triggers them. Every identifier in the script comes from this read, never from memory or a ticket's wording.
   Done when each column, association and value in the script is confirmed in source and you know which callbacks each chosen write method fires.

3. **Write paste-safe for that console.** Follow the matching reference: [`rails-console.md`](rails-console.md) for Ruby, [`iex.md`](iex.md) for Elixir. Each ends with a paste-safe checklist and a template data-fix script.
   Done when the script passes that checklist line by line.

4. **Make it safe to run.** Apply every rule under *Safety rules*.
   Done when the script shows its scope before the first write, rolls back by default, gives the same result when pasted twice, and ends with a verification count.

5. **Save and deliver.** A script that changes data is saved to `.tmfv/scripts/<task>-<slug>.rb` (Rails) or `.exs` (IEx) in the repo root — hardcoded, no setup (`.tmfv/` is gitignored globally). The task key (tracker key, e.g. `core-2401`) leads the name — take it from the branch name, ticket reference, or conversation; the slug alone when no task key exists. Save it with `dry_run` on, then put the file on the clipboard (`pbcopy < path`), so the user's next action is one paste. The reply leads with the path and the console command, then the dry run's expected output, the flip to the real run (the agent sets `dry_run = false` in the file and copies it again once the dry run output matches), and the verification query to run afterwards. A read-only lookup of a few lines stays inline, with no file.
   Done when the file exists on the clipboard and the reply states the path, the dry run's expected output and how the real run happens.

## Safety rules

Every rule applies to every script that changes data; a read-only lookup needs only *Scope* and *Output*.

- **Scope.** One named relation (`scope = ...`) selecting exactly the broken rows and excluding rows already fixed. The script prints the count and a 5-row sample before the first write. An explicit id list replaces the predicate when the user gave ids.
- **Dry run.** Writes run inside a transaction that ends in `ActiveRecord::Rollback` / `Repo.rollback/1` while `dry_run` is true; the flag is the only difference between the rehearsal and the real run. Rollback covers the database only: mailers, jobs, HTTP calls, PubSub and cache writes are gated by the same flag — skipped in the dry run, or switched off for the console process (the switches are in each console file).
- **Idempotent.** Pasting twice yields the same rows in the same state: the scope re-applies its condition per batch, so rows fixed by an earlier batch fall out of later ones.
- **Batched.** Fixed batch size (200–1000), one transaction per batch, a progress line per batch (`changed`, `failed`, last id). A single long transaction hits timeouts and holds locks: Ecto's default transaction timeout is 15 s, production Postgres often sets `statement_timeout` and `idle_in_transaction_session_timeout`.
- **Writes.** Bang methods (`update!`, `Repo.update!`) inside the batch transaction: a validation failure aborts the batch loudly. `update_columns`/`update_all`/`Repo.update_all` skip validations, callbacks and `updated_at` — use them only when skipping is the point, and say so in the reply.
- **Per-record failures.** All-or-nothing per batch is the default. When the user wants partial progress, isolate each record (transaction inside the loop; Ecto `mode: :savepoint`) and collect failures as `{id, reason}` for the summary.
- **Output.** `puts`/`IO.puts` with counts. The last expression of a statement is small (`nil`, `:ok`, a count): the REPL echoes it whole, and a 100k-id list drowns the progress lines. The script ends with a summary (`changed`, `skipped`, `failed`) and the scope's count again, which must match the count printed at the start.
