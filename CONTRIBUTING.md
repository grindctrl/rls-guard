# Contributing to rls-guard

Thanks for helping make RLS testing boring — in the good way.

## Setup

```bash
git clone <your fork>
cd rls-guard
npm install
docker compose up -d postgres   # test database
npm test                        # unit + integration suites
```

No Docker? Unit tests run regardless; integration suites auto-skip when no DB answers at `RLS_GUARD_TEST_URL`.

## Ground rules

- Conventional Commits (`feat:`, `fix:`, `docs:`, `test:`, `chore:`).
- Strict TypeScript; `npm run typecheck` must pass.
- Every behavior change ships with a test. Bug fixes first reproduce the bug as a failing test.
- Small PRs beat big ones. One concern per PR.
- Values are always parameterized; identifiers always go through `quoteIdent`. Never concatenate SQL.

## Good first issues

Issues labeled `good first issue` are scoped, tested patterns to follow — docs recipes, small features, translations. Pick one and comment before starting so work isn't duplicated.

## Releases

Maintainers: changesets. Add a changeset to your PR (`npx changeset`) describing the change.
