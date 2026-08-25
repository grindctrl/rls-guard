import type { PgLike, Row } from '../../src/query.js'

export interface RecordedCall {
  text: string
  values: unknown[]
}

export function mockClient(
  rows: Row[] = [],
  rowCount: number | null = 0
): PgLike & { calls: RecordedCall[] } {
  const calls: RecordedCall[] = []
  return {
    calls,
    async query(q: { text: string; values?: unknown[] }) {
      calls.push({ text: q.text, values: q.values ?? [] })
      return { rows, rowCount }
    },
  }
}
