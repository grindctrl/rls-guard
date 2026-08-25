import { Pool, type ClientConfig } from 'pg'
import { assertLocalTarget, RlsGuardConfigError, type ConnectOptions } from './guard.js'
import { quoteIdent, RlsClient } from './query.js'

export type JwtClaims = { sub: string } & Record<string, unknown>
export type ScenarioFn = (client: RlsClient) => Promise<void>

/** Duck-typed pool so unit tests can inject mocks; the real pg Pool satisfies this. */
export interface PoolLike {
  connect(): Promise<{
    query(q: { text: string; values?: unknown[] }): Promise<{
      rows: Record<string, unknown>[]
      rowCount: number | null
    }>
    release(): void
  }>
  end(): Promise<void>
}

async function impersonate(
  pool: PoolLike,
  role: string | null,
  claims: JwtClaims | null,
  fn: ScenarioFn
): Promise<void> {
  const client = await pool.connect()
  try {
    await client.query({ text: 'BEGIN', values: [] })
    if (role !== null) {
      await client.query({ text: `SET LOCAL ROLE ${quoteIdent(role, 'role name')}`, values: [] })
    }
    if (claims !== null) {
      await client.query({
        text: "SELECT set_config('request.jwt.claims', $1, true)",
        values: [JSON.stringify(claims)],
      })
    }
    await fn(new RlsClient({ query: (q) => client.query(q) }))
  } finally {
    await client.query({ text: 'ROLLBACK', values: [] }).catch(() => {})
    client.release()
  }
}

async function adminRun(pool: PoolLike, fn: ScenarioFn): Promise<void> {
  const client = await pool.connect()
  try {
    await client.query({ text: 'BEGIN', values: [] })
    await fn(new RlsClient({ query: (q) => client.query(q) }))
    await client.query({ text: 'COMMIT', values: [] })
  } catch (err) {
    await client.query({ text: 'ROLLBACK', values: [] }).catch(() => {})
    throw err
  } finally {
    client.release()
  }
}

/**
 * Test database handle. Every impersonation scenario runs inside a transaction
 * that always rolls back; only admin() commits.
 */
export class RlsDb {
  constructor(private readonly pool: PoolLike) {}

  /** Role=authenticated with Supabase JWT claims injected (`sub` required). */
  asUser(claims: JwtClaims, fn: ScenarioFn): Promise<void> {
    if (typeof claims?.sub !== 'string' || claims.sub.length === 0) {
      return Promise.reject(
        new RlsGuardConfigError('asUser requires a non-empty string `sub` (the user id).')
      )
    }
    const full = { role: 'authenticated', ...claims } // user keys win
    return impersonate(this.pool, 'authenticated', full, fn)
  }

  anon(fn: ScenarioFn): Promise<void> {
    return impersonate(this.pool, 'anon', null, fn)
  }

  asService(fn: ScenarioFn): Promise<void> {
    return impersonate(this.pool, 'service_role', null, fn)
  }

  asRole(role: string, fn: ScenarioFn): Promise<void> {
    quoteIdent(role, 'role name') // fail fast on bad identifiers
    return impersonate(this.pool, role, null, fn)
  }

  /** No impersonation; COMMITS on success. For seeding and global asserts. */
  admin(fn: ScenarioFn): Promise<void> {
    return adminRun(this.pool, fn)
  }

  close(): Promise<void> {
    return this.pool.end()
  }
}

export async function connect(options: ConnectOptions): Promise<RlsDb> {
  assertLocalTarget(options)

  let pool: Pool
  if ('connectionString' in options && options.connectionString != null) {
    pool = new Pool({ connectionString: options.connectionString })
  } else {
    pool = new Pool((options as { client: ClientConfig }).client)
  }

  try {
    const probe = await pool.connect()
    probe.release()
  } catch (cause) {
    await pool.end().catch(() => {})
    throw new RlsGuardConfigError(
      'Could not connect to Postgres. Is `supabase start` running, or is your docker compose service up? ' +
        `Original error: ${cause instanceof Error ? cause.message : String(cause)}`,
      { cause }
    )
  }
  return new RlsDb(pool)
}
