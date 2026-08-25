import { describe, expect, it } from 'vitest'
import { RlsGuardConfigError } from '../../src/guard.js'
import { RlsClient } from '../../src/query.js'
import { mockClient } from '../helpers/mockPg.js'

const U = { id: 'u1', name: 'Ann' }

describe('select', () => {
  it('generates SELECT * and returns rows', async () => {
    const c = mockClient([U])
    const rc = new RlsClient(c)
    await expect(rc.from('documents').select()).resolves.toEqual([U])
    expect(c.calls[0]).toEqual({
      text: 'SELECT * FROM "documents"',
      values: [],
    })
  })
})

describe('insert', () => {
  it('single row → parameterized INSERT, returns rowCount', async () => {
    const c = mockClient([], 1)
    const rc = new RlsClient(c)
    const res = await rc.from('documents').insert({ owner_id: 'x', title: 't' })
    expect(res).toEqual({ rowCount: 1 })
    expect(c.calls[0].text).toBe('INSERT INTO "documents" ("owner_id", "title") VALUES ($1, $2)')
    expect(c.calls[0].values).toEqual(['x', 't'])
  })

  it('multiple rows → multi-values INSERT', async () => {
    const c = mockClient([], 2)
    const rc = new RlsClient(c)
    await rc.from('t').insert([{ a: 1, b: 2 }, { a: 3, b: 4 }])
    expect(c.calls[0].text).toBe('INSERT INTO "t" ("a", "b") VALUES ($1, $2), ($3, $4)')
    expect(c.calls[0].values).toEqual([1, 2, 3, 4])
  })

  it('empty array throws config error', () => {
    const rc = new RlsClient(mockClient())
    expect(() => rc.from('t').insert([])).toThrow(RlsGuardConfigError)
  })

  it('mismatched row shapes throw', () => {
    const rc = new RlsClient(mockClient())
    expect(() => rc.from('t').insert([{ a: 1 } as never, { b: 2 } as never])).toThrow(/same columns/)
  })
})

describe('update', () => {
  it('.eq() chains and executes on await', async () => {
    const c = mockClient([], 1)
    const rc = new RlsClient(c)
    const res = await rc.from('documents').update({ title: 'new' }).eq('id', 'abc')
    expect(res).toEqual({ rowCount: 1 })
    expect(c.calls[0].text).toBe('UPDATE "documents" SET "title" = $1 WHERE "id" = $2')
    expect(c.calls[0].values).toEqual(['new', 'abc'])
  })

  it('works without .eq() (documented PG semantics)', async () => {
    const c = mockClient([], 3)
    const rc = new RlsClient(c)
    await rc.from('t').update({ a: 1 })
    expect(c.calls[0].text).toBe('UPDATE "t" SET "a" = $1')
  })

  it('empty values object throws', () => {
    const rc = new RlsClient(mockClient())
    expect(() => rc.from('t').update({})).toThrow(/non-empty/)
  })
})

describe('delete', () => {
  it('.eq() builds DELETE with WHERE', async () => {
    const c = mockClient([], 1)
    const rc = new RlsClient(c)
    await rc.from('documents').delete().eq('id', 'xyz')
    expect(c.calls[0].text).toBe('DELETE FROM "documents" WHERE "id" = $1')
    expect(c.calls[0].values).toEqual(['xyz'])
  })
})

describe('identifier validation', () => {
  it.each(['documents; drop table x', '1table', 'has-dash', 'has space', ''])(
    'rejects bad table name %j',
    (bad) => {
      const rc = new RlsClient(mockClient())
      expect(() => rc.from(bad)).toThrow(RlsGuardConfigError)
    }
  )

  it('rejects schema-qualified names with pointer to sql tag', () => {
    const rc = new RlsClient(mockClient())
    expect(() => rc.from('auth.users')).toThrow(/sql`/)
  })

  it('rejects bad column name in .eq()', () => {
    const rc = new RlsClient(mockClient())
    expect(() => rc.from('t').update({ a: 1 }).eq('bad col', 1)).toThrow(RlsGuardConfigError)
  })
})

describe('sql tag', () => {
  it('interpolates values as parameters', async () => {
    const c = mockClient([{ n: 7 }])
    const rc = new RlsClient(c)
    const rows =
      await rc.sql`select count(*) as n from documents where owner_id = ${'u1'} and is_public = ${true}`
    expect(rows).toEqual([{ n: 7 }])
    expect(c.calls[0].text).toBe(
      'select count(*) as n from documents where owner_id = $1 and is_public = $2'
    )
    expect(c.calls[0].values).toEqual(['u1', true])
  })
})
