import type { ClientConfig } from 'pg'

/** Options accepted by `rls.connect`. Exactly one source must be given. */
export type ConnectOptions =
  | { connectionString: string; dangerouslyAllowRemote?: boolean }
  | { client: ClientConfig; dangerouslyAllowRemote?: boolean }

/** Normalized shape used internally (both optional, validated at runtime). */
export type ResolvedTarget = {
  connectionString?: string
  client?: ClientConfig
  dangerouslyAllowRemote?: boolean
}

export class RlsGuardConfigError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'RlsGuardConfigError'
  }
}

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1'])

export function extractHost(opts: ResolvedTarget): string | undefined {
  if (opts.connectionString != null) {
    let parsed: URL
    try {
      parsed = new URL(opts.connectionString)
    } catch {
      throw new RlsGuardConfigError(`connectionString is not a valid URL: ${opts.connectionString}`)
    }
    if (parsed.hostname === '') {
      throw new RlsGuardConfigError(`connectionString has no host: ${opts.connectionString}`)
    }
    return parsed.hostname
  }
  return opts.client?.host
}

export function isLocalHost(host: string | undefined): boolean {
  if (host === undefined || host === '') return true // no host → unix socket default
  if (host.startsWith('/')) return true // socket directory path
  return LOCAL_HOSTS.has(host.toLowerCase())
}

/**
 * Trust-boundary guard: refuse anything that looks like a remote database
 * unless the caller explicitly opted in. Tests must never point at prod by
 * accident.
 */
export function assertLocalTarget(opts: ResolvedTarget): void {
  const sources = [opts.connectionString != null, opts.client != null].filter(Boolean).length
  if (sources !== 1) {
    throw new RlsGuardConfigError('Provide exactly one of connectionString or client.')
  }
  if (opts.dangerouslyAllowRemote) return
  const host = extractHost(opts)
  if (!isLocalHost(host)) {
    throw new RlsGuardConfigError(
      `Refusing remote database host "${host}". ` +
        'Point tests at localhost (docker compose or `supabase start`), ' +
        'or pass dangerouslyAllowRemote: true if you really mean it.'
    )
  }
}
