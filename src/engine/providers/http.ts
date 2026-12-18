import type { WireRequest } from './types'

export type CallErrorKind = 'network' | 'auth' | 'rate_limit' | 'bad_request' | 'server' | 'parse'

export class CallError extends Error {
  readonly kind: CallErrorKind
  readonly status?: number
  readonly body?: unknown
  constructor(kind: CallErrorKind, message: string, status?: number, body?: unknown) {
    super(message)
    this.name = 'CallError'
    this.kind = kind
    this.status = status
    this.body = body
  }
}

export interface HttpResult {
  status: number
  json: unknown
  durationMs: number
}

/** Sends a WireRequest with fetch and turns every failure into a CallError with a plain explanation. */
export async function send(wire: WireRequest, signal?: AbortSignal, fetchImpl: typeof fetch = fetch): Promise<HttpResult> {
  const t0 = performance.now()
  let res: Response
  try {
    res = await fetchImpl(wire.url, { method: 'POST', headers: wire.headers, body: JSON.stringify(wire.body), signal })
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e
    // The browser hides the reason, but on a web page this is almost always CORS or a wrong URL.
    throw new CallError('network',
      'The request did not reach the provider. Check the base URL. If it is right, the provider is blocking calls from a web page (CORS), often because of a header it does not allow. Try the other format for this provider, or a proxy.')
  }
  const text = await res.text()
  let json: unknown = text
  try { json = text ? JSON.parse(text) : null } catch { /* keep text */ }
  const durationMs = Math.round(performance.now() - t0)
  if (!res.ok) {
    const msg = errorMessage(json) ?? res.statusText
    const kind: CallErrorKind = res.status === 401 || res.status === 403 ? 'auth'
      : res.status === 429 ? 'rate_limit' : res.status >= 500 ? 'server' : 'bad_request'
    throw new CallError(kind, `${res.status}: ${msg}`, res.status, json)
  }
  if (typeof json !== 'object' || json === null) throw new CallError('parse', 'The provider did not return JSON.', res.status, text)
  return { status: res.status, json, durationMs }
}

function errorMessage(json: unknown): string | undefined {
  if (!json || typeof json !== 'object') return typeof json === 'string' && json ? json.slice(0, 300) : undefined
  const e = (json as { error?: unknown }).error
  if (typeof e === 'string') return e
  if (e && typeof e === 'object' && 'message' in e) return String((e as { message: unknown }).message)
  if ('message' in json) return String((json as { message: unknown }).message)
  return undefined
}

/** Never store or show the key: used before a WireRequest goes into a trace or a session file. */
export function redactHeaders(h: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(h)) {
    out[k] = /^(authorization|x-api-key)$/i.test(k) ? (v.startsWith('Bearer ') ? 'Bearer •••' : '•••') : v
  }
  return out
}
