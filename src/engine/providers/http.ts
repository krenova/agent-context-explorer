import { readSse } from './stream'
import type { WireRequest } from './types'

// The browser hides the reason, but on a web page this is almost always CORS or a wrong URL.
const NETWORK_MESSAGE = 'The request did not reach the provider. Check the base URL. If it is right, the provider is blocking calls from a web page (CORS), often because of a header it does not allow. Try the other format for this provider, or a proxy.'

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

export interface StreamResult extends HttpResult {
  /** How many events arrived. 0 when the provider ignored the stream request and sent plain JSON. */
  events: number
}

/**
 * Like send, but reads a server-sent event stream and hands each event to onEvent as it arrives.
 * If the provider answers with plain JSON instead, that JSON is returned as it is.
 */
export async function sendStream(
  wire: WireRequest, onEvent: (event: string, data: unknown) => void, finish: () => unknown,
  signal?: AbortSignal, fetchImpl: typeof fetch = fetch,
): Promise<StreamResult> {
  const t0 = performance.now()
  let res: Response
  try {
    res = await fetchImpl(wire.url, { method: 'POST', headers: wire.headers, body: JSON.stringify(wire.body), signal })
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e
    throw new CallError('network', NETWORK_MESSAGE)
  }
  const type = res.headers.get('content-type') ?? ''
  if (!res.ok || !res.body || !type.includes('text/event-stream')) {
    const text = await res.text()
    let json: unknown = text
    try { json = text ? JSON.parse(text) : null } catch { /* keep text */ }
    const durationMs = Math.round(performance.now() - t0)
    if (!res.ok) throw httpError(res, json)
    if (typeof json !== 'object' || json === null) throw new CallError('parse', 'The provider did not return JSON.', res.status, text)
    return { status: res.status, json, durationMs, events: 0 }
  }
  let events = 0
  for await (const ev of readSse(res.body)) {
    if (ev.data === '[DONE]') break
    let data: unknown = ev.data
    try { data = JSON.parse(ev.data) } catch { continue }
    events++
    try { onEvent(ev.event, data) } catch (e) {
      if (e instanceof CallError) throw new CallError(e.kind, e.message, res.status, e.body)
      throw e
    }
  }
  return { status: res.status, json: finish(), durationMs: Math.round(performance.now() - t0), events }
}

/** Sends a WireRequest with fetch and turns every failure into a CallError with a plain explanation. */
export async function send(wire: WireRequest, signal?: AbortSignal, fetchImpl: typeof fetch = fetch): Promise<HttpResult> {
  const t0 = performance.now()
  let res: Response
  try {
    res = await fetchImpl(wire.url, { method: 'POST', headers: wire.headers, body: JSON.stringify(wire.body), signal })
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e
    throw new CallError('network', NETWORK_MESSAGE)
  }
  const text = await res.text()
  let json: unknown = text
  try { json = text ? JSON.parse(text) : null } catch { /* keep text */ }
  const durationMs = Math.round(performance.now() - t0)
  if (!res.ok) throw httpError(res, json)
  if (typeof json !== 'object' || json === null) throw new CallError('parse', 'The provider did not return JSON.', res.status, text)
  return { status: res.status, json, durationMs }
}

function httpError(res: Response, json: unknown): CallError {
  const msg = errorMessage(json) ?? res.statusText
  const kind: CallErrorKind = res.status === 401 || res.status === 403 ? 'auth'
    : res.status === 429 ? 'rate_limit' : res.status >= 500 ? 'server' : 'bad_request'
  return new CallError(kind, `${res.status}: ${msg}`, res.status, json)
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
