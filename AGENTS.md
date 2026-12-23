## Refactoring
Refactor for extreme simplicity. Question every abstraction: inline anything used once,
delete layers that don't earn their keep. Aim to cut branches and lines substantially
(2–4x if the code allows it), but preserve all behavior, error handling, and edge cases.
Don't golf or compress readable code into dense one-liners. Use strict typing (no `any`,
no unchecked casts) and model state with discriminated unions plus exhaustive switches.
Apply typescript-eslint `strict-type-checked` rules. Before changing anything, list the
abstractions you plan to remove and why. Afterward, flag any behavior changes.

Adapt the typing and lint rules to the language in use:
- Use the strongest static typing it offers, with no escape hatches (`any`, `Object`,
  `interface{}`, `# type: ignore`, unchecked casts) unless unavoidable and explained.
- Model state with the language's tagged-union equivalent and exhaustive matching:
  TS unions + switch, Rust enums + match, Python Literal/dataclasses + match + assert_never,
  Kotlin/Java sealed types + when/switch, Swift enums.
- Apply the strictest standard lint config: typescript-eslint strict-type-checked,
  Ruff + mypy/pyright strict, Clippy pedantic, golangci-lint, etc.

## Readability
- Write code a competent developer new to this codebase understands on first read.
- Clear over clever. Descriptive names. Small functions that do one thing.
- Early returns; max 2 levels of nesting. Comments explain WHY, not WHAT.
- Follow the language's idioms and the project's existing conventions.

## Style
- Prefer functions and plain data over classes and inheritance where the language
  reasonably allows it. Never use inheritance just to share code.
- Prefer pure functions and immutable data. Keep side effects at the edges.
- No academic FP (currying, point-free, monad stacks) unless the codebase already uses it.

## Errors
- Never swallow errors. Every handler handles, rethrows, or logs with context.
- Represent expected failures as values where idiomatic (Result, error returns,
  { ok, error }); reserve exceptions for the unexpected.
- Validate all external input at the boundary.

## Process
- Ask before adding any dependency.
- Keep diffs focused: no unrelated refactors or reformatting.
- Delete dead code, unused imports, and commented-out code.


## Change report (required for every task)

After finishing the task, create `docs/changes/<module-folder>/<task-id>-<short-name>.md`,
in the folder matching the task's own folder under `docs/tasks/`
(e.g. `docs/changes/01-foundation/1.2-shared-tsconfig.md`). Write it for a developer who knows
JS/Next.js but has never seen this codebase or these tools. Plain language, no filler.
Leave out any section that doesn't apply; never invent content to fill one.

### 1. Summary
2–3 sentences: what changed and why, in terms of the task's Goal.

### 2. Files changed
A table: | File | Status (added/modified/deleted) | One-line description |
Group by workspace. Every touched file appears exactly once.

### 3. How it fits together
Explain how data, control, or configuration flows through what you built.
- For runtime code: trace one real request/event end to end, naming the files and
  functions it passes through.
- For config/tooling: show the inheritance or execution chain
  (e.g. base.json → node.json → services/api/tsconfig.json; `bun turbo typecheck` →
  each workspace's `typecheck` script → `tsc --noEmit`).
Include a small Mermaid diagram when there are 3+ moving parts.

### 4. Design decisions (ADRs)
One entry per real decision, numbered ADR-1, ADR-2, …, in this format:

**ADR-N: <decision in one line>**
- **Context:** the problem or constraint that forced a choice.
- **Decision:** what we did.
- **Alternatives considered:** what else was possible and why it lost.
- **Trade-offs:** what this costs us or what can go wrong, and how the code handles it.
- **Revisit when:** the concrete condition that would make us change this.
- **Source:** "task spec" if the task dictated it, "my choice" if you decided it.

Only record decisions where a reasonable engineer could have chosen differently.
Skip the obvious ones.

### 5. Concepts to know
Briefly explain any setting, pattern, or tool a JS developer may not know
(e.g. what `noUncheckedIndexedAccess` catches, with a 2-line code example).

### 6. Acceptance criteria check
A checklist mapping each acceptance criterion to how it's satisfied
(file + how to verify, e.g. the command to run and its expected output).

### 7. Gotchas & follow-ups
- Anything surprising, fragile, or easy to break later.
- Anything deferred, out of scope, or assumed. Flag assumptions clearly.
- Any behavior that differs from the task spec, and why.

Rules:
- The report must match the actual code. If you change code afterward, update the report.
- Reference files with relative paths so they're clickable.
- Keep it under ~300 lines; link to code rather than pasting large chunks.