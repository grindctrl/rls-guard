import { connect, RlsDb } from './core.js'
import { RlsGuardConfigError } from './guard.js'
import { RlsClient, TableRef } from './query.js'

export type { ConnectOptions } from './guard.js'
export type { JwtClaims, ScenarioFn } from './core.js'
export type { Row, MutationResult, PgLike } from './query.js'

export { RlsGuardConfigError }
export { RlsClient, TableRef } from './query.js'
export { RlsDb, connect }

/** Primary entry: rls.connect({ connectionString }) */
export const rls = { connect }
