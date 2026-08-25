import { describe, expect, it } from 'vitest'
import { RlsDb, connect } from '../../src/core.js'
import { RlsGuardConfigError } from '../../src/guard.js'
import { mockClient } from '../helpers/mockPg.js'

const U1 = '11111111-1111-1111-1111-111111111111'

function mockPool(client = mockClient()) {
  let released = 0
  return {
    client,
    calls: client.calls,
    get releaseCount() {
      return released
    },
    async connect() {
      return { ...client, release: () => { released++ } }
    },
    async end() {},
  }
}

describe('connect option validation', () => {
  it('throws when neither source given', async () => {
    await expect(connect({} as never)).rejects.toThrow(RlsGuardConfigError)
  })

  it('throws when both sources given', async () => {
    await expect(
      connect({ connectionString: 'postgresql://p@localhost/db', client: {} } as never)
    ).rejects.toThrow(/exactly one/)
  })

  it('refuses remote hosts', async () => {
    await expect(
      connect({ connectionString: 'postgresql://p@remote.example.com/db' })
    ).rejects.toThrow(/dangerouslyAllowRemote/)
  })
})

describe('scenario orchestration', () => {
  it('asUser emits BEGIN → SET LOCAL ROLE → set_config → fn queries → ROLLBACK', async () => {
    const pool = mockPool()
    const db = new RlsDb(pool)
    await db.asUser({ sub: U1 }, async (c) => {
      await c.from('documents').select()
    })
    const texts = pool.calls.map((call) => call.text)
    expect(texts[0]).toBe('BEGIN')
    expect(texts[1]).toMatch(/^SET LOCAL ROLE "authenticated"$/)
    expect(texts[2]).toContain('set_config')
    expect(texts).toContain('SELECT * FROM "documents"')
    expect(texts[texts.length - 1]).toBe('ROLLBACK')
    expect(pool.releaseCount).toBe(1)
  })

  it('claims JSON carries sub and default role=authenticated', async () => {
    const pool = mockPool()
    const db = new RlsDb(pool)
    await db.asUser({ sub: U1 }, async () => {})
    const cfgCall = pool.calls.find((call) => call.text.includes('set_config'))
    expect(cfgCall).toBeDefined()
    const claims = JSON.parse(cfgCall!.values[0] as string)
    expect(claims.sub).toBe(U1)
    expect(claims.role).toBe('authenticated')
  })

  it('user-supplied role claim overrides the default', async () => {
    const pool = mockPool()
    const db = new RlsDb(pool)
    await db.asUser({ sub: U1, role: 'custom_auth' }, async () => {})
    const claims = JSON.parse(
      pool.calls.find((call) => call.text.includes('set_config'))!.values[0] as string
    )
    expect(claims.role).toBe('custom_auth')
  })

  it('empty sub rejected before touching the pool', async () => {
    const pool = mockPool()
    const db = new RlsDb(pool)
    await expect(db.asUser({ sub: '' }, async () => {})).rejects.toThrow(RlsGuardConfigError)
    expect(pool.calls).toHaveLength(0)
  })

  it('anon and asService set roles without claims', async () => {
    const pool = mockPool()
    const db = new RlsDb(pool)
    await db.anon(async () => {})
    await db.asService(async () => {})
    const texts = pool.calls.map((call) => call.text)
    expect(texts).toContain('SET LOCAL ROLE "anon"')
    expect(texts).toContain('SET LOCAL ROLE "service_role"')
    expect(pool.calls.some((call) => call.text.includes('set_config'))).toBe(false)
  })

  it('asRole rejects invalid role names', () => {
    const pool = mockPool()
    const db = new RlsDb(pool)
    // Sync throw by design: fail-fast before any SQL runs (spec §5).
    expect(() => db.asRole('bad role; drop', async () => {})).toThrow(RlsGuardConfigError)
  })

  it('fn error still rolls back and releases, then propagates', async () => {
    const pool = mockPool()
    const db = new RlsDb(pool)
    const boom = new Error('boom')
    await expect(
      db.anon(async () => {
        throw boom
      })
    ).rejects.toBe(boom)
    expect(pool.calls.at(-1)!.text).toBe('ROLLBACK')
    expect(pool.releaseCount).toBe(1)
  })

  it('admin commits on success', async () => {
    const pool = mockPool()
    const db = new RlsDb(pool)
    await db.admin(async (c) => {
      await c.from('documents').insert({ t: 'seed' })
    })
    expect(pool.calls.at(-1)!.text).toBe('COMMIT')
  })

  it('admin rolls back on throw', async () => {
    const pool = mockPool()
    const db = new RlsDb(pool)
    await expect(
      db.admin(async () => {
        throw new Error('x')
      })
    ).rejects.toThrow('x')
    expect(pool.calls.at(-1)!.text).toBe('ROLLBACK')
  })
})
