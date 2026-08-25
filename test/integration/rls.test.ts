import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Pool } from 'pg'
import { connect, type RlsDb } from '../../src/core.js'
import { dbAvailable, resetSchema, TEST_URL, U1, U2 } from './setup.js'

// Top-level await lets vitest skip cleanly when no database is running.
const ready = await dbAvailable()

const D1 = '00000000-0000-4000-8000-000000000001' // owned by U1, private
const D4 = '00000000-0000-4000-8000-000000000004' // owned by U2, private

describe.runIf(ready)('rls-guard against real Postgres', () => {
  let db: RlsDb
  let adminPool: Pool

  beforeAll(async () => {
    adminPool = await resetSchema()
    db = await connect({ connectionString: TEST_URL })
  })

  afterAll(async () => {
    await db.close()
    await adminPool.end()
  })

  it('authenticated user sees own + public rows (3)', async () => {
    await db.asUser({ sub: U1 }, async (u1) => {
      const rows = await u1.from('documents').select()
      expect(rows).toHaveLength(3) // d1, d2 (own) + d3 (public)
      expect(rows.map((r) => r.title)).toContain('u1-private')
      expect(rows.map((r) => r.title)).not.toContain('u2-private')
    })
  })

  it('other user sees their own + foreign public (3)', async () => {
    await db.asUser({ sub: U2 }, async (u2) => {
      expect(await u2.from('documents').select()).toHaveLength(3) // d3, d4 + d2
    })
  })

  it('anon sees nothing (no anon policy exists)', async () => {
    await db.anon(async (a) => {
      expect(await a.from('documents').select()).toHaveLength(0)
    })
  })

  it('service role bypasses RLS (all 4 rows)', async () => {
    await db.asService(async (svc) => {
      expect(await svc.from('documents').select()).toHaveLength(4)
    })
  })

  it('auth.uid() resolves from injected claims', async () => {
    await db.asUser({ sub: U1 }, async (u1) => {
      const rows = await u1.sql`select auth.uid() as uid`
      expect(rows[0].uid).toBe(U1)
    })
  })

  it('insert own row succeeds; insert for someone else violates policy (42501)', async () => {
    await db.asUser({ sub: U1 }, async (u1) => {
      const res = await u1.from('documents').insert({ owner_id: U1, title: 'mine' })
      expect(res.rowCount).toBe(1)
      await expect(
        u1.from('documents').insert({ owner_id: U2, title: 'not-mine' })
      ).rejects.toMatchObject({ code: '42501' })
    })
  })

  it('update of another owner row silently matches 0 rows (USING filter)', async () => {
    await db.asUser({ sub: U1 }, async (u1) => {
      const res = await u1.from('documents').update({ title: 'hijack' }).eq('id', D4)
      expect(res.rowCount).toBe(0)
    })
  })

  it('update of own row hits exactly 1', async () => {
    await db.asUser({ sub: U1 }, async (u1) => {
      const res = await u1.from('documents').update({ title: 'renamed' }).eq('id', D1)
      expect(res.rowCount).toBe(1)
    })
  })

  it('delete respects ownership (foreign row → 0 rows affected)', async () => {
    await db.asUser({ sub: U2 }, async (u2) => {
      expect((await u2.from('documents').delete().eq('id', D1)).rowCount).toBe(0)
    })
  })

  it('scenarios roll back — nothing persists between them', async () => {
    await db.asUser({ sub: U1 }, async (u1) => {
      await u1.from('documents').insert({ owner_id: U1, title: 'ghost' })
      expect(await u1.from('documents').select()).toHaveLength(4) // visible inside own tx
    })
    await db.asService(async (svc) => {
      const rows = await svc.from('documents').select()
      expect(rows.filter((r) => r.title === 'ghost')).toHaveLength(0) // gone after rollback
      expect(rows).toHaveLength(4) // fixture intact
    })
  })

  it('parallel scenarios isolate correctly', async () => {
    await Promise.all([
      db.asUser({ sub: U1 }, async (u1) => {
        expect(await u1.from('documents').select()).toHaveLength(3)
        await u1.from('documents').insert({ owner_id: U1, title: 'par-u1' })
        expect(await u1.from('documents').select()).toHaveLength(4) // sees own uncommitted write
      }),
      db.asUser({ sub: U2 }, async (u2) => {
        // Must NOT see U1's concurrent uncommitted insert.
        expect(await u2.from('documents').select()).toHaveLength(3)
      }),
    ])
  })

  it('admin commits — seeding persists beyond the transaction', async () => {
    await db.admin(async (root) => {
      await root.from('documents').insert({
        id: '88888888-8888-4888-a888-888888888888',
        owner_id: U2,
        title: 'seeded',
        is_public: true,
      })
    })
    await db.asService(async (svc) => {
      expect(await svc.from('documents').select()).toHaveLength(5) // 4 fixture + committed seed
    })
    // Clean up the committed seed so other runs stay deterministic.
    await db.admin(async (root) => {
      await root.from('documents').delete().eq('title', 'seeded')
    })
  })
})
