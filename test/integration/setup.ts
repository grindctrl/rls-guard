import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Pool } from 'pg'

export const TEST_URL =
  process.env.RLS_GUARD_TEST_URL ?? 'postgresql://postgres:postgres@localhost:54322/postgres'

let available: boolean | null = null

/** True once, if a server answers at TEST_URL. Lets suites self-skip offline. */
export async function dbAvailable(): Promise<boolean> {
  if (available === null) {
    try {
      const p = new Pool({ connectionString: TEST_URL })
      const c = await p.connect()
      c.release()
      await p.end()
      available = true
    } catch {
      available = false
    }
  }
  return available
}

/** Apply fixtures.sql with an admin pool; returns the pool for closing. */
export async function resetSchema(): Promise<Pool> {
  const pool = new Pool({ connectionString: TEST_URL })
  const sql = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'fixtures.sql'), 'utf8')
  await pool.query(sql)
  return pool
}

export const U1 = '11111111-1111-1111-1111-111111111111'
export const U2 = '22222222-2222-2222-2222-222222222222'
