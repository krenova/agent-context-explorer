import { anthropicMessages } from './anthropicMessages'
import { CallError, redactHeaders, send } from './http'
import { openaiChat } from './openaiChat'
import type { Connection, ModelRequest, ModelResponse, Protocol, ProtocolAdapter, WireRequest } from './types'

export * from './types'
export { PRESETS } from './presets'
export type { ProviderPreset } from './presets'
export { CallError, redactHeaders } from './http'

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
  purpose?: 'hook_judge' | 'memory_summary'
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
}

export async function callModel(
  conn: Connection, req: ModelRequest, opts: { signal?: AbortSignal; fetchImpl?: typeof fetch } = {},
): Promise<CallRecord> {
  const adapter = adapterFor(conn.protocol)
  const wire = adapter.toWire(conn, req)
  const rec: CallRecord = {
    request: req,
    wire: { ...wire, headers: redactHeaders(wire.headers) },
    startedAt: new Date().toISOString(),
  }
  try {
    const res = await send(wire, opts.signal, opts.fetchImpl)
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
