import { describe, expect, it } from 'vitest'
import { connect, RlsDb, RlsGuardConfigError, rls } from '../src/index.js'

describe('smoke', () => {
  it('exposes connect under rls namespace', () => {
    expect(typeof rls.connect).toBe('function')
  })

  it('exports named pieces too', () => {
    expect(connect).toBeTypeOf('function')
    expect(RlsDb).toBeTypeOf('function')
    expect(new RlsGuardConfigError('x').name).toBe('RlsGuardConfigError')
  })
})
