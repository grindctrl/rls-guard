# rls-guard
[![CI](https://github.com/grindctrl/rls-guard/actions/workflows/ci.yml/badge.svg)](https://github.com/grindctrl/rls-guard/actions/workflows/ci.yml)

**Test your Supabase / Postgres Row-Level Security policies as real users — in transactions that always roll back.**

Policies reviewed as prose leak data. Policies tested as code don't ship broken.

```ts
import { rls } from 'rls-guard'

const db = await rls.connect({
  connectionString: 'postgresql://postgres:postgres@localhost:54322/postgres',
})

await db.asUser({ sub: userId }, async (user) => {
  // sees only what THIS user may see
  expect(await user.from('documents').select()).toHaveLength(2)

  // cross-tenant writes are refused by the database itself
  await expect(user.from('documents').insert({ owner_id: otherUserId })).rejects.toThrow()
})

await db.anon(async (anon) => {
  expect(await anon.from('documents').select()).toHaveLength(0)
})
```

Works with **any JS test runner** — bring your own `expect`. One dependency: `pg`.

## How it works

Every scenario runs inside a transaction:

```sql
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"…","role":"authenticated"}', true);
-- your queries — policies evaluate exactly as they would in production
ROLLBACK;  -- always: role, claims, and writes vanish together
```

Supabase helpers like `auth.uid()` read `request.jwt.claims`, so policies behave precisely as they do for a signed-in user. Rollback means zero cleanup code and zero risk to your data.

**Honest limitation:** claims are injected, not cryptographically verified — this tests *policy logic*, not token validity. It is an RLS tester, not an auth tester.

## Quickstart

```bash
npm i -D rls-guard
# need a database with your schema + policies:
docker compose up -d postgres   # or: supabase start
```

```ts
// vitest example — Jest/mocha identical except matchers
import { rls } from 'rls-guard'

const db = await rls.connect({ connectionString: process.env.TEST_DATABASE_URL })
```

### Plain Postgres (no Supabase)?

Define your own `auth.uid()` equivalent — see [`test/integration/fixtures.sql`](test/integration/fixtures.sql) for the pattern. Grant membership so impersonation can switch roles:

```sql
GRANT anon, authenticated TO postgres;
```

(Supabase projects already grant these.)

## Safety rails

- Refuses non-localhost databases unless you pass `dangerouslyAllowRemote: true`.
- All values are parameterized. Table/column names are strictly validated identifiers.

## API

| Call | Runs as | Claims |
|---|---|---|
| `db.asUser(claims, fn)` | `authenticated` | required `sub`; `role:"authenticated"` added unless overridden |
| `db.anon(fn)` | `anon` | none |
| `db.asService(fn)` | `service_role` | none |
| `db.asRole(role, fn)` | named role | none |
| `db.admin(fn)` | connecting role | none — **commits** (use for seeding) |

Query surface per client: `.from(t).select()` · `.from(t).insert(row|rows)` · `.from(t).update(vals).eq(col,v)` · `.from(t).delete().eq(col,v)` · `` .sql`raw ${param}` ``

Mutations resolve `{ rowCount }`; denials throw the native Postgres error (assert on `code: '42501'`).

## Contributing

PRs welcome — start with [`CONTRIBUTING.md`](CONTRIBUTING.md) and the [`good first issue`](https://github.com/grindctrl/rls-guard/issues?q=is%3Aissue+label%3A%22good+first+issue%22) label. CI runs the full matrix against Postgres 16 on every PR.

## License

MIT
