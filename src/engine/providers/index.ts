import { anthropicMessages } from './anthropicMessages'
import { CallError, redactHeaders, send, sendStream } from './http'
import { accumulatorFor, streamingBody, type StreamDelta } from './stream'
import { openaiChat } from './openaiChat'
import type { Connection, ModelRequest, ModelResponse, Protocol, ProtocolAdapter, WireRequest } from './types'

export * from './types'
export { PRESETS } from './presets'
export type { ProviderPreset } from './presets'
export { CallError, redactHeaders } from './http'
export type { StreamDelta } from './stream'

const ADAPTERS: Record<Protocol, ProtocolAdapter> = {
  'openai-chat': openaiChat,
  'anthropic-messages': anthropicMessages,
}

export function adapterFor(protocol: Protocol): ProtocolAdapter {
  return ADAPTERS[protocol]
}

/** One API call, with everything the inspector needs. The key never leaves `conn`. */
/** Which agent run an API call belongs to, so sub-agent calls can be shown nested under the call that started them. */
export interface CallMeta {
  agentId: string
  agentName: string
  runId: string
  /** Run that delegated to this one (absent for the orchestrator). */
  parentRunId?: string
  /** The tool call, in the parent run, that started this run. */
  parentToolCallId?: string
  /** Messages in this run's history before its own first message. */
  historyLen: number
  /** What this call is for. Absent means an ordinary agent call. */
  purpose?: 'hook_judge' | 'memory_summary' | 'route'
  /** The hook node a judge call belongs to. */
  hookId?: string
  /** Names this call's first message when it is not a plain user message, e.g. a validation retry. */
  note?: string
  /** Set when a memory strategy trimmed the history before this run, e.g. "last 2 turns: kept 4 of 10 messages". */
  memoryNote?: string
}

export interface CallRecord {
  meta?: CallMeta
  request: ModelRequest
  wire: WireRequest // headers already redacted
  status?: number
  rawResponse?: unknown
  response?: ModelResponse
  error?: { kind: string; message: string }
  durationMs?: number
  startedAt: string
  /** Set when the response arrived as a stream: how many events it came in. rawResponse is then rebuilt from them. */
  streamEvents?: number
}

export async function callModel(
  conn: Connection, req: ModelRequest,
  opts: { signal?: AbortSignal; fetchImpl?: typeof fetch; onDelta?: (d: StreamDelta) => void } = {},
): Promise<CallRecord> {
  const adapter = adapterFor(conn.protocol)
  const plain = adapter.toWire(conn, req)
  // Stream only when someone is watching and the connection allows it.
  const streaming = !!opts.onDelta && conn.stream !== false
  const wire = streaming ? { ...plain, body: streamingBody(conn.protocol, plain.body) } : plain
  const rec: CallRecord = {
    request: req,
    wire: { ...wire, headers: redactHeaders(wire.headers) },
    startedAt: new Date().toISOString(),
  }
  try {
    let res
    if (streaming) {
      const acc = accumulatorFor(conn.protocol)
      res = await sendStream(wire, (ev, data) => { for (const d of acc.push(ev, data)) opts.onDelta?.(d) }, () => acc.result(), opts.signal, opts.fetchImpl)
      if (res.events) rec.streamEvents = res.events
    } else res = await send(wire, opts.signal, opts.fetchImpl)
    rec.status = res.status
    rec.rawResponse = res.json
    rec.durationMs = res.durationMs
    try {
      rec.response = adapter.fromWire(res.json)
    } catch (e) {
      throw new CallError('parse', (e as Error).message, res.status, res.json)
    }
  } catch (e) {
    if (e instanceof CallError) {
      rec.error = { kind: e.kind, message: e.message }
      rec.status = e.status
      rec.rawResponse = e.body
    } else throw e
  }
  return rec
}
