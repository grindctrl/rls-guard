import { describe, expect, it } from 'vitest'
import {
  RlsGuardConfigError,
  assertLocalTarget,
  extractHost,
  isLocalHost,
} from '../../src/guard.js'

describe('extractHost', () => {
  it('parses hostname from connectionString', () => {
    expect(extractHost({ connectionString: 'postgresql://u:p@localhost:5432/db' })).toBe('localhost')
    expect(extractHost({ connectionString: 'postgresql://u:p@db.example.com:6543/db' })).toBe('db.example.com')
    expect(extractHost({ connectionString: 'postgresql://u:p@127.0.0.1/db' })).toBe('127.0.0.1')
  })

  it('reads host from client config', () => {
    expect(extractHost({ client: { host: 'db.example.com' } })).toBe('db.example.com')
    expect(extractHost({ client: {} })).toBeUndefined()
  })

  it('throws on malformed connectionString', () => {
    // URL ctor accepts most things; force garbage through explicit invalid input
    expect(() => extractHost({ connectionString: 'http://' })).toThrow(RlsGuardConfigError)
  })
})

describe('isLocalHost', () => {
  it('accepts loopback and sockets', () => {
    expect(isLocalHost(undefined)).toBe(true) // unix socket default
    expect(isLocalHost('/var/run/postgresql')).toBe(true) // socket dir
    expect(isLocalHost('localhost')).toBe(true)
    expect(isLocalHost('LOCALHOST')).toBe(true)
    expect(isLocalHost('127.0.0.1')).toBe(true)
    expect(isLocalHost('::1')).toBe(true)
  })

  it('rejects remote hosts', () => {
    expect(isLocalHost('db.example.com')).toBe(false)
    expect(isLocalHost('10.0.0.5')).toBe(false)
  })
})

describe('assertLocalTarget', () => {
  it('passes localhost url', () => {
    expect(() =>
      assertLocalTarget({ connectionString: 'postgresql://postgres:postgres@localhost:54322/postgres' })
    ).not.toThrow()
  })

  it('throws for remote url naming the flag', () => {
    expect(() =>
      assertLocalTarget({ connectionString: 'postgresql://u:p@db.supabase.co:5432/postgres' })
    ).toThrow(/dangerouslyAllowRemote/)
  })

  it('allows remote when flag set', () => {
    expect(() =>
      assertLocalTarget({
        connectionString: 'postgresql://u:p@db.supabase.co:5432/postgres',
        dangerouslyAllowRemote: true,
      })
    ).not.toThrow()
  })

  it('throws when both sources provided', () => {
    expect(() =>
      assertLocalTarget({
        connectionString: 'postgresql://postgres@localhost/db',
        client: { host: 'localhost' },
      } as never)
    ).toThrow(RlsGuardConfigError)
  })

  it('throws when neither source provided', () => {
    expect(() => assertLocalTarget({} as never)).toThrow(/exactly one/)
  })
})

describe('RlsGuardConfigError', () => {
  it('has its own name', () => {
    const e = new RlsGuardConfigError('x')
    expect(e.name).toBe('RlsGuardConfigError')
    expect(e).toBeInstanceOf(Error)
  })
})
