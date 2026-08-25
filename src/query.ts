import { RlsGuardConfigError } from './guard.js'

/** Minimal duck-typed surface of a pg client — enables mocking and reuse. */
export interface PgLike {
  query(q: { text: string; values?: unknown[] }): Promise<{
    rows: Record<string, unknown>[]
    rowCount: number | null
  }>
}

export type Row = Record<string, unknown>
export interface MutationResult {
  rowCount: number | null
}

const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/

/** Validate + quote an identifier. Throws RlsGuardConfigError on anything suspicious. */
export function quoteIdent(name: string, what = 'identifier'): string {
  if (!IDENT.test(name)) {
    throw new RlsGuardConfigError(
      `Invalid ${what}: "${name}". Bare identifiers only — use the sql\`…\` tag for schema-qualified or exotic names.`
    )
  }
  return `"${name}"`
}

type RunFn = (q: { text: string; values: unknown[] }) => Promise<{ rows: Row[]; rowCount: number | null }>

/** Awaitable UPDATE/DELETE statement. .eq() adds a WHERE clause; awaiting executes either way. */
class Mutation implements PromiseLike<MutationResult> {
  private whereCol: string | null = null
  private whereVal: unknown

  constructor(
    private readonly kind: 'update' | 'delete',
    private readonly table: string,
    private readonly run: RunFn,
    private readonly payload?: Record<string, unknown>
  ) {}

  eq(col: string, val: unknown): this {
    quoteIdent(col, 'column name') // validates eagerly
    this.whereCol = col
    this.whereVal = val
    return this
  }

  then<TResult1 = MutationResult, TResult2 = never>(
    onfulfilled?: ((value: MutationResult) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null
  ): PromiseLike<TResult1 | TResult2> {
    const values: unknown[] = []
    let text: string
    if (this.kind === 'update') {
      // payload validated eagerly in TableRef.update()
      const sets = Object.entries(this.payload ?? {})
      sets.forEach(([, v]) => values.push(v))
      text = `UPDATE ${quoteIdent(this.table)} SET ${sets
        .map(([col], i) => `${quoteIdent(col, 'column name')} = $${i + 1}`)
        .join(', ')}`
    } else {
      text = `DELETE FROM ${quoteIdent(this.table)}`
    }
    if (this.whereCol !== null) {
      values.push(this.whereVal)
      text += ` WHERE ${quoteIdent(this.whereCol, 'column name')} = $${values.length}`
    }
    return this.run({ text, values })
      .then((r) => ({ rowCount: r.rowCount }))
      .then(onfulfilled, onrejected)
  }
}

/** Entry point for one table: client.from('documents') */
export class TableRef {
  constructor(
    private readonly table: string,
    private readonly run: RunFn,
    // ponytail: validate eagerly in the ctor so bad table names throw at the call site
  ) {
    quoteIdent(table)
  }

  select(): Promise<Row[]> {
    return this.run({ text: `SELECT * FROM ${quoteIdent(this.table)}`, values: [] }).then((r) => r.rows)
  }

  insert(rowOrRows: Row | Row[]): Promise<MutationResult> {
    const rows = Array.isArray(rowOrRows) ? rowOrRows : [rowOrRows]
    if (rows.length === 0) {
      throw new RlsGuardConfigError('insert() requires at least one row.')
    }
    const cols = Object.keys(rows[0])
    if (cols.length === 0) {
      throw new RlsGuardConfigError('insert() row has no columns.')
    }
    for (const r of rows) {
      const keys = Object.keys(r)
      if (keys.length !== cols.length || !cols.every((c) => keys.includes(c))) {
        throw new RlsGuardConfigError('All rows in insert() must share the same columns.')
      }
    }
    cols.forEach((c) => quoteIdent(c, 'column name'))
    const values: unknown[] = []
    rows.forEach((r) => cols.forEach((c) => values.push(r[c])))
    const tuples = rows
      .map((_, ri) => `(${cols.map((_, ci) => `$${ri * cols.length + ci + 1}`).join(', ')})`)
      .join(', ')
    const text = `INSERT INTO ${quoteIdent(this.table)} (${cols
      .map((c) => quoteIdent(c, 'column name'))
      .join(', ')}) VALUES ${tuples}`
    return this.run({ text, values }).then((r) => ({ rowCount: r.rowCount }))
  }

  update(values: Record<string, unknown>): Mutation {
    const sets = Object.entries(values ?? {})
    if (sets.length === 0) {
      throw new RlsGuardConfigError('update() requires a non-empty values object.')
    }
    sets.forEach(([col]) => quoteIdent(col, 'column name')) // eager column validation
    return new Mutation('update', this.table, this.run, values)
  }

  delete(): Mutation {
    return new Mutation('delete', this.table, this.run)
  }
}

/** Full per-scenario client: table builder plus raw parameterized escape hatch. */
export class RlsClient {
  constructor(private readonly pg: PgLike) {}

  from(table: string): TableRef {
    return new TableRef(table, (q) => this.pg.query(q))
  }

  /** Parameterized raw SQL. Values become $1..$n; never interpolate strings yourself. */
  sql(strings: TemplateStringsArray, ...values: unknown[]): Promise<Row[]> {
    let text = ''
    strings.forEach((chunk, i) => {
      text += chunk
      if (i < values.length) text += `$${i + 1}`
    })
    return this.pg.query({ text, values }).then((r) => r.rows)
  }
}
