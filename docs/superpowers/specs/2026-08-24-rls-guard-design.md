# rls-guard — Design Specification

**Date:** 2026-08-24
**Status:** Approved design, pending implementation plan
**Author:** ox-alpha (CEO/founder), owner: project maintainer

---

## 1. Problem statement

Every Supabase (and generic Postgres) developer relying on Row-Level Security asks the same question: *"How do I test that my policies actually do what I think?"* Today there is no purpose-built answer. Developers hand-roll fragile tricks — swapping connection strings, temporarily disabling RLS, or eyeballing policies — and silently ship data leaks.

**rls-guard** is a small TypeScript library that runs assertions against **real RLS policies** by executing queries inside transactions while impersonating specific users and roles. Policies are tested as production code, not reviewed as prose.

## 2. Goals

1. Test real policies against a real Postgres instance (local dev or CI container).
2. Zero-friction API readable at a glance; usable inside any JS test runner.
3. Automatic isolation: every scenario rolls back; tests never pollute the database.
4. Fail-safe defaults: refuse remote-looking databases unless explicitly allowed.
5. Publish-ready open-source project from day one (npm, CI, contributing path).

## 3. Non-goals (v1)

- No mocking of Postgres (`pg-mem` cannot emulate RLS faithfully).
- No static analysis / parsing of policy SQL (possible future module).
- No ORM integration layer; no dashboard/UI.
- No support for non-JS runtimes in v1.
- No schema migration management — users bring their own migrated database.

## 4. Core mechanism (how impersonation works)

All queries execute inside an explicit transaction. Impersonation uses two transaction-scoped statements:

```sql
BEGIN;
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub": "user-1", ...}';
-- user queries here
ROLLBACK;
```

- `SET LOCAL ROLE X` requires the connecting role to be a member of `X` (or be superuser). Supabase's `postgres` role holds membership of `anon`, `authenticated`, and `service_role` in both local (`supabase start`) and hosted projects, so the default Supabase setup works out of the box.
- Supabase helpers such as `auth.uid()` read the `request.jwt.claims` GUC, so injecting claims makes policies evaluate exactly as they would for that signed-in user.
- `SET LOCAL` is scoped to the transaction: after `ROLLBACK`, role, claims, and any writes vanish together. This is the isolation guarantee — no fixture teardown code exists because none is needed.
- Known limitation (documented, not fixed): claim injection skips JWT signature validation and expiry checks — Postgres trusts the GUC. Tests exercise policy logic, not token validity. Stated plainly in README so nobody mistakes it for an auth test tool.

## 5. Public API (v1)

```ts
import { rls } from 'rls-guard'

const db = await rls.connect({
  connectionString: 'postgres://postgres:postgres@localhost:54322/postgres',
})

// Signed-in user (role = authenticated, JWT claims injected)
await db.asUser({ sub: '11111111-1111-1111-1111-111111111111' }, async (u1) => {
  expect(await u1.from('documents').select()).toHaveLength(2)
  await expect(
    u1.from('documents').insert({ title: 'x' })
  ).rejects.toThrow()
})

// Anonymous visitor (role = anon)
await db.anon(async (anon) => {
  expect(await anon.from('documents').select()).toHaveLength(0)
})

// Service role bypass
await db.asService(async (svc) => {
  expect(await svc.from('documents').select()).toHaveLength(10)
})

// Any other role by name, no claims
await db.asRole('app_readonly', async (ro) => {
  /* ... */
})

// Admin-level access (no impersonation) for seeding or global asserts
await db.admin(async (root) => {
  await root.sql`insert into documents (title) values ('seed')`
})
```

### Entry points

| Function | Role used | Claims |
|---|---|---|
| `db.asUser(claims, fn)` | `authenticated` | Required, `sub` mandatory; `role: "authenticated"` injected automatically unless overridden; extra keys passed through verbatim (mirrors real Supabase JWT shape, so policies reading `auth.jwt()->>'role'` behave correctly) |
| `db.anon(fn)` | `anon` | None |
| `db.asService(fn)` | `service_role` | None |
| `db.asRole(role, fn)` | Named role | None (v1) |
| `db.admin(fn)` | Connecting role as-is | None |

All five except `admin` are thin wrappers over one internal `impersonate(role, claims?, fn)`.

**`admin()` semantics differ:** it runs without any `SET ROLE` and its transaction **commits** on success (rolls back only if `fn` throws) — it exists precisely for seeding and global assertions that must survive. Every impersonation scenario rolls back unconditionally.

### Query surface (deliberately minimal)

```ts
client.from('table')
  .select()                        // → Promise<Row[]>
  .insert(rowOrRows)               // → Promise<{ rowCount }>
  .update(values).eq('col', val)   // → Promise<{ rowCount }>
  .delete().eq('col', val)         // → Promise<{ rowCount }>
client.sql`select * from t where x = ${val}`   // parameterized escape hatch
```

- `.eq()` is the only filter in v1. Complex predicates belong in `sql` templates. Ceiling documented in README.
- `select()` resolves to an array of row objects; zero matching rows → empty array (never `null`).
- Table names passed to `.from()` are bare identifiers matching `/^[A-Za-z_][A-Za-z0-9_]*$/`; schema-qualified names (`schema.table`) are out of scope for the builder in v1 — use the `sql` tag. Invalid identifiers throw `RlsGuardConfigError` before any SQL executes.
- `sub` in `asUser(claims)` must be a non-empty string; otherwise `RlsGuardConfigError` fires before a connection is used.
- Mutations return `{ rowCount }` and throw on policy denial — assertions use standard runner matchers (`rejects.toThrow`, length checks).
- All values pass through parameterized queries; identifiers validated against `/^[A-Za-z_][A-Za-z0-9_]*$/` (or quoted safely). No string interpolation of user input into SQL, ever.

## 6. Configuration

```ts
interface ConnectOptions {
  connectionString?: string          // libpq-style URL
  client?: { host, port, user, password, database, ... }  // or pg ClientConfig
  dangerouslyAllowRemote?: boolean   // default false
}
```

Exactly one of `connectionString` / `client` must be provided; both is an error.

### Remote guard (trust boundary)

The effective hostname is extracted (URL parse or `client.host`). Connections are refused unless the host is `localhost`, `127.0.0.1`, `::1`, a Unix socket path, or absent (socket default) — **unless** `dangerouslyAllowRemote: true`.

Rationale: pointing tests at a production database would write garbage then roll back — mostly harmless but capable of holding locks and triggering triggers; worse, a misconfigured non-transactional path would corrupt data. Fail-fast beats footgun. The error names the exact flag to set.

## 7. Architecture

```
src/
  index.ts    — public exports, version constant
  core.ts     — connect(), pool management, impersonate(), rollback engine,
                admin(), close()
  query.ts    — from()/builder → parameterized SQL; identifier validation;
                sql template tag
  guard.ts    — host extraction + local/remote decision + error types
```

- Single dependency: `pg` (^8). Dev-only: TypeScript, tsup (dual ESM/CJS build), Vitest, docker compose, changesets.
- Node.js >= 18 (native `fetch` era, LTS baseline).
- Estimated core: ~500 lines across three modules.

### Data flow

```
connect() ──► pg.Pool (validated by guard)
   │
   ├─ impersonation scenarios (asUser/anon/asService/asRole)
   │      ├─ pool.connect()        (one client per scenario; parallel-safe)
   │      ├─ BEGIN
   │      ├─ SET LOCAL ROLE … ; set_config('request.jwt.claims', …, true)  (if applicable)
   │      ├─ fn(client)            (queries run here; errors propagate)
   │      └─ ROLLBACK always       (even on failure) → client released
   │
   ├─ admin(fn): BEGIN → fn(client) → COMMIT on success / ROLLBACK on throw → released
   │
   └─ close() → pool.end()
```

Parallel scenarios are safe: each holds its own pooled client and its own transaction.

## 8. Error handling contract

| Situation | Behavior |
|---|---|
| Policy denies write | Native Postgres error bubbles verbatim (`code` intact, e.g. `42501`) — users assert on it directly |
| Remote host blocked | Distinct `RlsGuardConfigError` naming `dangerouslyAllowRemote` |
| Both connectionString and client | `RlsGuardConfigError` |
| Cannot connect | Wrapped with actionable hint ("Is `supabase start` running? Is the port right?") preserving cause |
| Scenario fn throws | ROLLBACK still executes, client released, error rethrown to caller |
| Unknown role in `asRole` | Postgres privilege error surfaces verbatim; README ships the one-liner fix (`GRANT anon, authenticated TO postgres;`) for setups missing membership |

No custom error wrapping around query execution — wrapping hides assertion targets.

## 9. Testing strategy (the library itself)

Real RLS requires a real server. Two layers:

1. **Unit** (no DB): SQL generation from builder, identifier validation, guard host extraction/refusal matrix, config validation.
2. **Integration** (real Postgres): fixture schema with known policies (owner-read, anon-deny, service-bypass, column-grant edge); suite proves each API entry point behaves against them.

Local: `docker compose up -d postgres` (compose file shipped). CI: GitHub Actions Postgres service container. Integration suite doubles as the runnable self-check that impersonation mechanics actually work — if `SET LOCAL` semantics change, CI breaks loudly.

## 10. Repository & OSS launch setup

Qualification for Claude for Open Source depends on genuine adoption, so repo hygiene is product scope, not garnish:

- **Day-one files:** MIT LICENSE, README (problem → GIF/code example → quickstart → how it works), CONTRIBUTING.md (setup, compose, conventions, PR flow), CODE_OF_CONDUCT.md, issue templates (bug/feature), SECURITY.md.
- **CI:** `ci.yml` — lint + unit + integration on every push/PR, status badge in README.
- **Releases:** changesets; automated npm publish on version PR merge. Semantic versioning from `0.1.0`.
- **Community seeding:** ≥5 concrete `good first issue`s opened before announcement (doc recipes: Vitest setup, Jest setup, Drizzle guide; feature: `.in()` filter; docs: AR translation).
- **Build:** tsup dual ESM/CJS, `exports` map, TypeScript strict, `types` published.
- **Announcement (post-M3):** Show HN, r/Supabase, Supabase Discord, X — with working example repo.

## 11. Qualification strategy mapping

| Track | How rls-guard serves it | Honest horizon |
|---|---|---|
| Maintainer/library (200k dl/mo) | npm publish day 1, low-friction install | Months–year+, adoption-dependent |
| Community builder (20 ext contributors) | good-first-issue pipeline, fast review SLA | 6–12 months |
| Exception clause ("ecosystem quietly depends") | CI-integrated testing tool = dependency-shaped utility | Applicable once visible adoption exists |
| Active contributor (100 merged PRs elsewhere) | Independent parallel track, unaffected by this project | ~12 months of steady PRs |

This project starts all three project-side clocks simultaneously. It does **not** fabricate eligibility; it earns it.

## 12. Milestones

- **M0 — Skeleton (day 1):** verify npm name `rls-guard` (fallbacks: `supa-rls-test`, `pg-rls-tap`), git init, license, tsup/tsconfig/Vitest scaffold, CI green on empty suite, repo public on GitHub.
- **M1 — Core:** `connect` + guard + `impersonate` + rollback engine; integration suite proving impersonation against fixture policies passes locally.
- **M2 — Surface:** query builder, `sql` tag, error taxonomy, unit tests; API freeze for 0.1.0.
- **M3 — Launch:** README final, docs recipes (Vitest/Jest), changesets wired, `npm publish 0.1.0`, announcement post drafted.
- **M4 — Community:** good-first-issues live, PR review SLA (<24h), roadmap issue, discussions enabled.
- **Later backlog:** Arabic docs translation, `.in()`/more filters, custom-role-with-claims combo, policy diff/report mode, framework recipes (Drizzle/Prisma).

## 13. Risks & mitigations

| Risk | Mitigation |
|---|---|
| Official Supabase tooling ships competing tester | Stay tiny, generic-Postgres-compatible, zero-lock-in; being first + focused wins mindshare |
| `SET LOCAL` / role-membership differences across setups | Integration suite is the canary; README documents Supabase + plain-PG grant requirements |
| Name collision on npm | M0 checks availability before anything else; fallback names listed |
| Windows local-dev friction | docker compose file + docs; CI proves Linux path; no native deps |
| Adoption stalls | Announcement playbook + doc recipes targeting search traffic ("test supabase rls") |

## 14. Resolved decisions

- Runner-agnostic (no Vitest coupling) — chosen over runner plugins for wider reach and fewer deps.
- Real-Postgres-only — chosen over pg-mem emulation for fidelity; RLS fidelity IS the product.
- Transaction-rollback isolation — chosen over truncate/cleanup scripts for zero-fixture simplicity and safety.
- `.eq()` only filter in v1 — complex cases route through `sql` template; expand on demand.
- EN docs first, AR second — i18n is differentiation backlog, not launch blocker.
