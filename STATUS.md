# rls-guard — build status (2026-08-24)

## Where we are

All 20 project files ARE written and match the plan (plus 3 bug fixes found in
static review). What is BLOCKED is execution tooling: this session's permission
classifier ("claude-sonnet-5 temporarily unavailable") is refusing every
state-changing harness action — Bash, PowerShell, Agent, Workflow, CronCreate.
File Read/Write/Edit still work, which is how the code got here.

## Files present (uncommitted — git add/commit blocked too)

- Scaffold: package.json, tsconfig.json, .gitignore, LICENSE
- Source: src/guard.ts, src/query.ts, src/core.ts, src/index.ts (final exports)
- Unit tests: test/smoke.test.ts, test/unit/{guard,query,core}.test.ts,
  test/helpers/mockPg.ts
- Integration: docker-compose.yml, test/integration/{fixtures.sql,setup.ts,rls.test.ts}
- OSS kit: README.md, CONTRIBUTING.md, CODE_OF_CONDUCT.md, SECURITY.md,
  .github/workflows/ci.yml, .github/ISSUE_TEMPLATE/{bug,feature_request}.yml
- Release: .changeset/config.json (release scripts already in package.json)
- Docs: docs/superpowers/specs/2026-08-24-rls-guard-design.md,
  docs/superpowers/plans/2026-08-24-rls-guard.md

## Resume sequence (run when tools recover)

```bash
cd C:/Users/HP/sleath_ox-alpha
git add docs/ && git commit -m "docs: spec + plan"
git checkout -b rls-guard-v0.1
npm view rls-guard version        # expect E404; if taken -> STOP, rename needed
npm install
npm run typecheck                 # expect exit 0
npm test                          # unit suites pass; integration self-skips w/o DB
docker compose up -d postgres     # then re-run: npm test  (full matrix incl. integration)
npm run build                     # dist/ ESM+CJS+types
node -e "console.log(typeof require('./dist/index.cjs').rls.connect)"   # function
node -e "import('./dist/index.js').then(m => console.log(typeof m.rls.connect))"  # function
```

Then commit per task boundaries (T1 scaffold → T2 vitest → T3 guard → T4 query
→ T5 core → T6 fixtures → T7 integration → T8 index → T9 ci.yml → T10 OSS docs
→ T11 changesets), dispatch spec-compliance + code-quality reviewers per
superpowers:subagent-driven-development, then T12 repo push + good-first-issues
+ publish (needs human for gh auth / npm login).

## Fixes already applied vs original plan text

1. asRole double-quoting bug (quoteIdent applied twice) — fixed in src/core.ts
   and plan Task 5 code block.
2. Eager validation so config errors throw synchronously at call site (spec §5:
   "before any SQL executes") — TableRef ctor validates table name, insert()
   throws instead of Promise.reject, update() validates emptiness+columns
   eagerly. Fixed in src/query.ts and plan Task 4 code block.
3. Mutation.then no longer duplicates the update()-empty check.

## Known-good reasoning, pending machine verification

Type-level sweep done by hand (target ES2022, NodeNext, strict): mock pool
satisfies PoolLike structurally; Array.at needs ES2022 lib (present);
Error cause option valid under target ES2022. NOT yet verified by tsc/vitest —
treat as unproven until the resume sequence runs green.
