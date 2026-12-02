# Rails console (Ruby): IRB and Pry

The Ruby side of a console script. Consoles: `bin/rails console` (IRB by default; Pry when the Gemfile has `pry-rails`) and `bin/rails console --sandbox` (every write rolls back on exit — the rehearsal environment, available in production too). File-script route: `bin/rails runner script.rb`.

## How the paste is read

IRB and Pry evaluate line by line: a line that is a complete expression runs at once; `def`, `do`/`end`, `begin`, heredocs and lambdas keep the REPL waiting for their closing line. Blank lines inside an open expression are fine in both.

- **Continuation = trailing operator.** Break a chain after `.`, `&.`, `|`, `,`, `=>`, `&&` or `||`; the next line continues the same expression.
- **A line never starts with `.`.** IRB raises a syntax error; Pry runs the line as a shell command (`User.` newline `.where(...)` → `sh: where: command not found`). A chain either fits on one line or ends every line with its operator.
- **`rescue` lives inside `begin`, `def` or `do`.** A bare top-level `rescue` is a syntax error: write `begin ... rescue ... end`.
- **Helpers are lambdas bound to variables** — `fix = ->(user) { ... }`, called with `fix.call(user)` or `users.each(&fix)`. A top-level `def` becomes a private method on `Object` that outlives the paste and collides with the next one.
- **Flags are variables** (`dry_run = true`), not constants: a constant re-pasted warns "already initialized".
- **REPL bindings are read, never assigned**: `_` and `__` (last results), `_ex_` (last exception), Pry's `_pry_`, `_out_`, `_dir_`.
- **Result echo.** Each top-level expression prints its value. `scope.pluck(:id)` for 100k rows prints 100k rows; `find_each`/`find_in_batches` with a block return `nil`.

## Rails idioms

- Scope and sample: `scope = User.where(...)`; `scope.count`; `scope.limit(5).pluck(:id, :email)`.
- Batching: `scope.find_in_batches(batch_size: 500) { |users| ... }` walks the primary key in id ranges and re-applies the predicate per batch, so rows fixed by an earlier batch drop out of later ones. The batch order comes from the primary key — leave `order` out of a batched relation.
- Dry run: `ActiveRecord::Base.transaction do ...; raise ActiveRecord::Rollback if dry_run; end` — rolls back and is not re-raised.
- Writes: `user.update!(attrs)` runs validations and callbacks, raises `ActiveRecord::RecordInvalid`; `user.update_columns(attrs)` skips validations, callbacks and `updated_at`; `scope.update_all(attrs)` is one SQL statement with no callbacks.
- Side-effect switches for the console process, set only while `dry_run`: `ActionMailer::Base.perform_deliveries = false`; `ActiveJob::Base.queue_adapter = :test` (enqueued jobs collect in `ActiveJob::Base.queue_adapter.enqueued_jobs` for inspection).
- SQL noise: `ActiveRecord::Base.logger = nil` silences the query log that would drown the progress lines.
- Stale code: app code changed since the console booted needs `reload!` before the paste (development only; production runs the deployed code).
- Checks after the write: `app` (integration session — `app.get path`, `app.response.status`) and `helper` (view and route helpers).
- Recovery: `Ctrl+C` clears a half-pasted expression in IRB; in Pry type `!` on the continuation prompt to clear the buffer.

## Paste-safe checklist

Run over the final script before delivering:

1. No line starts with `.`; every continued line ends with its operator.
2. Every `rescue` sits inside `begin`, `def` or `do`.
3. Helpers are lambdas bound to variables; flags are variables; no `_`-prefixed names are assigned.
4. No `class`/`module` — a file script.
5. The last expression of every statement is `nil`, `puts` output or a count.
6. Every multi-line expression is complete on its closing line.

## Template

```ruby
# Flip dry_run to false, re-paste, and the same script commits.
scope = User.where(plan: "legacy").where(migrated_at: nil)
puts "to fix: #{scope.count}"
pp scope.limit(5).pluck(:id, :email)

dry_run = true
changed = 0
failed = []

scope.find_in_batches(batch_size: 500) do |users|
  begin
    ActiveRecord::Base.transaction do
      users.each do |user|
        user.update!(plan: "current", migrated_at: Time.current)
        changed += 1
      end
      raise ActiveRecord::Rollback if dry_run
    end
    puts "#{changed} changed, last id #{users.last.id}"
  rescue ActiveRecord::RecordInvalid => e
    failed.concat(users.map(&:id))
    puts "batch from id #{users.first.id} rolled back: #{e.record.errors.full_messages.to_sentence}"
  end
end

puts "dry run: #{dry_run} | changed: #{changed}, failed: #{failed.size}"
pp failed.first(10)
puts "remaining: #{scope.count}"
nil
```

Per-record isolation instead of per-batch: move the `transaction` block inside `users.each` and rescue there.

Verified against IRB 1.15.1 (Ruby 3.4) and Pry 0.14.2 by pasting line by line; Rails facts from the Rails Command Line guide (`--sandbox`, `app`, `helper`, `runner`) and `ActiveRecord::Transactions::ClassMethods`.
