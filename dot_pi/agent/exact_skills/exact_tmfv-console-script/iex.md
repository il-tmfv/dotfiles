# IEx (Elixir): Phoenix consoles

The Elixir side of a console script. Consoles: `iex -S mix` and the `mix phx.server` shell (development, loads `.iex.exs`) and a remote release shell (`bin/app remote`, production). File-script route: `mix run script.exs`.

## How the paste is read

IEx evaluates eagerly line by line: a line that is a complete expression runs at once; `fn`, `case`, `cond`, `with`, `do`/`end` blocks and open brackets keep the shell waiting for the closing line. Blank lines inside an open expression are fine.

- **`|>` ends lines, never starts one.** A line beginning with `|>` is shorthand for `v() |> ...` — the previous expression's result — so it silently pipes the wrong value, or raises `pipe shorthand is not allowed immediately after a match expression`. A pipeline is one expression: every line of it ends with `|>`.
- **Helpers are `fn`s bound to variables** — `fix = fn user -> ... end`, called with `fix.(user)` or `Enum.map(users, fix)`. Bare `def` raises `cannot invoke def/2 outside module`.
- **`defmodule` is loaded into the running node.** It compiles, and a name matching an app module replaces it for every process on that node until restart — on a remote production shell that is a hot code swap by accident. In-memory modules also miss the protocols consolidated at release build. Modules are file-script material.
- **State what you use.** `alias MyApp.Repo`, `import Ecto.Query`, `require Ecto.Query` go at the top: shell directives persist for the session, and a remote shell has none of the project's aliases guaranteed.
- **Flags are variables** (`dry_run? = true`); rebinding a variable is fine.
- **Result echo.** Each top-level expression prints its value, truncated at IEx's inspect limit. `Enum.each` returns `:ok`; a bare `Repo.all(ids_query)` for 100k rows still echoes a screenful.
- **Background work stays unlinked.** `Task.async` and `spawn_link` tie a crash to the shell process: the shell restarts and every variable is gone. Use `Task.start/1`, `Task.async_nolink/1`, `Task.Supervisor.async_nolink/2` — or, for anything that writes, the app's job queue.
- **Recovery:** `#iex:break` on its own line abandons a half-pasted expression.

## Ecto idioms

- Scope and sample: `scope = from(u in User, where: u.plan == "legacy" and is_nil(u.migrated_at))` (the `from` macro needs `import Ecto.Query`); `Repo.aggregate(scope, :count)`; `scope |> select([u], u.id) |> limit(5) |> Repo.all()`.
- Ids up front: `ids = scope |> select([u], u.id) |> order_by([u], u.id) |> Repo.all(timeout: :infinity)`, then `Stream.chunk_every(ids, 500)`. Ids are small; re-running the scope picks up only what is left.
- Dry run: `Repo.transaction(fn -> ...; if dry_run?, do: Repo.rollback(:dry_run) end)` → `{:error, :dry_run}`. `Repo.transaction/2` commits unless the function raises or calls `Repo.rollback/1` — a returned `{:error, reason}` still commits. Ecto ≥ 3.14 has `Repo.transact/2`, which rolls back on `{:error, reason}`; use the one the project's Ecto has.
- Timeouts: `Repo.transaction/2` and every query default to 15 s (`:timeout`). A batch that can run longer takes `timeout: :infinity` — which is why batches, not one transaction, carry a long run.
- Writes: `user |> User.changeset(%{...}) |> Repo.update!()` runs the changeset's validations and raises `Ecto.InvalidChangesetError`; `Ecto.Changeset.change/2` applies no validations; `Repo.update_all(query, set: [plan: "current"])` returns `{count, nil}`, skips callbacks and leaves `updated_at` to be set by hand.
- Per-record isolation inside one transaction: `Repo.update(changeset, mode: :savepoint)` — a failed row rolls back to the savepoint instead of aborting the transaction (otherwise every later statement raises `25P02 in_failed_sql_transaction`).
- Streams: `Repo.stream(query, max_rows: 500)` only inside a transaction.
- Transactions are per process: a `Task` started inside one writes over its own connection and is not rolled back.
- SQL noise: `Logger.configure(level: :info)` silences Ecto's `:debug` query log; `:debug` restores it.
- Side effects: mailers and `Phoenix.PubSub.broadcast` are not rolled back — gate them on `dry_run?`. Oban inserts are rows in the same database, so the rollback covers them.
- Stale code: a development shell recompiles on `recompile()`; a remote production shell runs the deployed code.

## Paste-safe checklist

Run over the final script before delivering:

1. No line starts with `|>`; every pipeline line ends with `|>` or closes the expression.
2. No `def`/`defmodule`/`defstruct` — a file script.
3. `alias`/`import`/`require` for every module and macro used are in the paste.
4. Helpers are `fn`s bound to variables; flags are variables.
5. No `Task.async`, `spawn_link`, `Agent.start_link`.
6. The last expression of every statement is `:ok`, printed output or a count.
7. Every multi-line expression is complete on its closing line.

## Template

```elixir
alias MyApp.Repo
import Ecto.Query
alias MyApp.Accounts.User

scope = from(u in User, where: u.plan == "legacy" and is_nil(u.migrated_at))
IO.puts("to fix: #{Repo.aggregate(scope, :count, timeout: :infinity)}")
scope |> select([u], u.id) |> limit(5) |> Repo.all() |> IO.inspect(label: "sample ids")

# Flip dry_run? to false, re-paste, and the same script commits.
dry_run? = true
fix_batch = fn ids ->
  Repo.transaction(fn ->
    from(u in User, where: u.id in ^ids)
    |> Repo.all()
    |> Enum.each(fn user ->
      user
      |> User.changeset(%{plan: "current", migrated_at: DateTime.utc_now()})
      |> Repo.update!()
    end)
    if dry_run?, do: Repo.rollback(:dry_run)
  end, timeout: :infinity)
end

scope
|> select([u], u.id)
|> order_by([u], u.id)
|> Repo.all(timeout: :infinity)
|> Stream.chunk_every(500)
|> Enum.map(fn ids ->
  try do
    case fix_batch.(ids) do
      {:ok, _} -> {:committed, length(ids)}
      {:error, :dry_run} -> {:dry_run, length(ids)}
    end
  rescue
    e ->
      IO.puts("batch #{hd(ids)}..#{List.last(ids)} failed: #{Exception.message(e)}")
      {:failed, length(ids)}
  end
end)
|> Enum.reduce(%{}, fn {status, n}, acc -> Map.update(acc, status, n, &(&1 + n)) end)
|> IO.inspect(label: "result")

IO.puts("remaining: #{Repo.aggregate(scope, :count, timeout: :infinity)}")
```

Per-record isolation instead of per-batch: wrap each `Repo.update!` in its own `Repo.transaction`, or pass `mode: :savepoint` to `Repo.update!/2` and rescue inside `Enum.each`. `DateTime.utc_now()/0` matches a `:utc_datetime` column; a `:naive_datetime` column takes `NaiveDateTime.utc_now()/0`.

Verified against IEx 1.20.5 (docs: "Pasting multiline expressions into IEx", "Remote shells"; pasted line by line) and Ecto.Repo 3.14 (`transaction/2`, `transact/2`, `rollback/1`, `stream/2`, `update_all/3`; DBConnection's 15 s transaction timeout).
