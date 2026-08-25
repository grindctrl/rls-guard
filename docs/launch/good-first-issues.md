# Good-first-issue seeds — post after CI is green

Five scoped, genuinely useful issues. Each names files, shows the target API,
and has acceptance criteria — the format first-time contributors can actually finish.
Post via the `gh` commands at the bottom (or GitHub web UI).

---

## Issue 1 — Add a CI status badge to the README

**Labels:** `good first issue`, `documentation`

The repo has CI (.github/workflows/ci.yml) but nothing advertises its status.

**Acceptance:**
- Badge line added directly under the `# rls-guard` heading in README.md:

```md
[![CI](https://github.com/grindctrl/rls-guard/actions/workflows/ci.yml/badge.svg)](https://github.com/grindctrl/rls-guard/actions/workflows/ci.yml)
```

- Badge renders and links to the workflow page.

---

## Issue 2 — Add a Jest-flavored example next to the Vitest one

**Labels:** `good first issue`, `documentation`

README says "works with any JS test runner" but only shows Vitest matchers.

**Acceptance:**
- New short subsection under Quickstart: "Using Jest" — same scenario written
  with Jest idioms (`expect(rows).toHaveLength(2)`,
  `await expect(promise).rejects.toThrow()`), no new claims about behavior.

---

## Issue 3 — `.select()` gains `.orderBy(column)` 

**Labels:** `good first issue`

Tests asserting row sets don't care about order today, but tests asserting
*first* rows do — currently they must drop to the raw ``sql`` tag.

**Target API:**

```ts
const rows = await client.from('documents').select().orderBy('created_at')
// SELECT * FROM "documents" ORDER BY "created_at"
```

**Notes:**
- Follow the existing pattern in `src/query.ts`: validate the column with
  `quoteIdent(col, 'column name')` eagerly, build SQL lazily on await.
- Direction (`ASC`/`DESC`) out of scope unless trivial — say so in your PR if skipped.

**Acceptance:**
- Unit tests in `test/unit/query.test.ts` mirroring the existing `update`/`delete`
  describe blocks (SQL text assertion + identifier-rejection case).

---

## Issue 4 — `.select()` gains `.limit(n)`

**Labels:** `good first issue`

Companion to #3. Same builder pattern.

**Target API:**

```ts
const rows = await client.from('documents').select().limit(10)
// SELECT * FROM "documents" LIMIT 10
```

**Notes:**
- `n` is a value, not an identifier — it must go through `$1` parameterization,
  never string interpolation.

**Acceptance:** unit tests asserting both SQL text and the values array.

---

## Issue 5 — Cover the connect() failure path with a unit test

**Labels:** `good first issue`, `testing`

`src/core.ts` wraps connection failures in a helpful RlsGuardConfigError
("Could not connect… Is `supabase start` running…"). No test pins this behavior,
so a refactor could silently break the message contract.

**Hint:** pointing at an unreachable loopback port needs no database —

```ts
await expect(
  connect({ client: { host: '127.0.0.1', port: 1 } })
).rejects.toThrow(RlsGuardConfigError)
```

**Acceptance:**
- Test in `test/unit/core.test.ts` asserting both the error type and that the
  original cause's message appears inside the wrapper's message.
- Must complete quickly (connection-refused on loopback fails fast; no timeouts).

---

## Post them all (needs gh CLI, run once CI is green)

```bash
cd C:/Users/HP/sleath_ox-alpha

gh issue create -R grindctrl/rls-guard -l "good first issue,documentation" \
  -t "Add a CI status badge to the README" \
  -b "See acceptance criteria: the badge line goes directly under the '# rls-guard' heading. Details agreed in maintainer notes (docs/launch/good-first-issues.md)."

gh issue create -R grindctrl/rls-guard -l "good first issue,documentation" \
  -t "Add a Jest-flavored example next to the Vitest one" \
  -b "README claims 'works with any JS test runner' but only shows Vitest matchers. Add a short Jest variant under Quickstart."

gh issue create -R grindctrl/rls-guard -l "good first issue" \
  -t "select(): add .orderBy(column)" \
  -b "Builder-style ORDER BY with eager quoteIdent validation, lazy SQL build on await. Unit tests mirror the update/delete describe blocks."

gh issue create -R grindctrl/rls-guard -l "good first issue" \
  -t "select(): add .limit(n)" \
  -b "LIMIT via $n parameterization (never interpolated). Unit tests assert SQL text + values array."

gh issue create -R grindctrl/rls-guard -l "good first issue,testing" \
  -t "Unit-test the connect() failure-wrapping path" \
  -b "connect({client:{host:'127.0.0.1',port:1}}) should reject with RlsGuardConfigError whose message includes the original cause. No DB needed."
```
