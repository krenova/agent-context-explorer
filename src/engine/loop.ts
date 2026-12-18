// The smallest useful agent loop: call the model, run any tool calls, send the results back,
// repeat until the model stops or a limit is hit. Every API call is recorded.
import type { LiveEvent, ToolKind } from './tracing/live'
import { callModel, type CallMeta, type CallRecord, type Connection, type ToolResultPart, type Message, type ModelRequest, type ModelSettings, type ToolDef } from './providers'

/** Passed to a tool so it can tell which run and which model tool call it belongs to (sub-agents use this to nest their trace). */
export interface ToolContext {
  runId: string
  toolCallId: string
}

export interface LoopTool extends ToolDef {
  run(args: Record<string, unknown>, ctx?: ToolContext): Promise<string>
  /** How often this tool may fail before it is switched off for the rest of the run. Default 1. */
  retries?: number
  /** For the live step list: what sort of tool this is, and a friendly name. */
  kind?: ToolKind
  label?: string
}

export interface RunLimits {
  /** Always applies; default 8. */
  maxApiCalls?: number
  /** 0 or absent: no limit. */
  maxToolCalls?: number
  maxTokens?: number
}

export interface LoopResult {
  messages: Message[]
  calls: CallRecord[]
  output: string
  stoppedBy: 'done' | 'limit' | 'error'
  /** Which limit stopped the run. */
  limitReason?: string
}

export const DEFAULT_TOOL_RETRIES = 1

export async function runLoop(opts: {
  conn: Connection
  model: string
  system?: string
  history: Message[]
  userText: string
  /** Extra text blocks sent in the first user message, after userText (e.g. knowledge base passages). */
  userExtras?: string[]
  tools?: LoopTool[]
  settings?: ModelSettings
  limits?: RunLimits
  /** Same as limits.maxApiCalls; kept for simple callers. */
  maxApiCalls?: number
  fetchImpl?: typeof fetch
  signal?: AbortSignal
  /** Identifies this run in the trace. Without it, calls carry no meta. */
  meta?: Omit<CallMeta, 'historyLen'>
  /** Called as soon as each API call finishes, in order. Used to build one trace across nested runs. */
  onCall?: (rec: CallRecord) => void
  /** Live progress for the UI. When given, responses are streamed so thinking and text appear as they arrive. */
  onEvent?: (e: LiveEvent) => void
}): Promise<LoopResult> {
  const emit = opts.onEvent ?? (() => {})
  const runId = opts.meta?.runId ?? ''
  const tools = opts.tools ?? []
  const maxCalls = opts.limits?.maxApiCalls ?? opts.maxApiCalls ?? 8
  const maxToolCalls = opts.limits?.maxToolCalls ?? 0
  const maxTokens = opts.limits?.maxTokens ?? 0
  const messages: Message[] = [
    ...opts.history,
    { role: 'user', parts: [{ type: 'text', text: opts.userText }, ...(opts.userExtras ?? []).map((text) => ({ type: 'text' as const, text }))] },
  ]
  const calls: CallRecord[] = []
  const failures = new Map<string, number>()
  let toolsRun = 0
  let tokens = 0
  const stop = (limitReason: string): LoopResult => ({ messages, calls, output: '', stoppedBy: 'limit', limitReason })

  while (calls.length < maxCalls) {
    const req: ModelRequest = {
      model: opts.model, system: opts.system, messages: [...messages],
      tools: tools.map(({ name, description, parameters }) => ({ name, description, parameters })),
      settings: opts.settings,
    }
    const callId = `${runId}@${calls.length}`
    emit({ type: 'call_start', callId, meta: opts.meta })
    const onDelta = opts.onEvent ? (delta: import('./providers').StreamDelta) => emit({ type: 'delta', callId, delta }) : undefined
    const rec = await callModel(opts.conn, req, { fetchImpl: opts.fetchImpl, signal: opts.signal, onDelta })
    if (opts.meta) rec.meta = { ...opts.meta, historyLen: opts.history.length }
    calls.push(rec)
    opts.onCall?.(rec)
    emit({ type: 'call_end', callId, ok: !!rec.response, toolCalls: rec.response?.parts.filter((p) => p.type === 'tool_call').length ?? 0, error: rec.error?.message })
    if (!rec.response) return { messages, calls, output: '', stoppedBy: 'error' }
    tokens += rec.response.usage.inputTokens + rec.response.usage.outputTokens
    messages.push({ role: 'assistant', parts: rec.response.parts })
    const toolCalls = rec.response.parts.filter((p) => p.type === 'tool_call')
    if (!toolCalls.length) {
      const output = rec.response.parts.filter((p) => p.type === 'text').map((p) => p.text).join('')
      return { messages, calls, output, stoppedBy: 'done' }
    }
    if (maxTokens && tokens >= maxTokens) return stop(`the token limit (${maxTokens.toLocaleString()}) was reached`)
    if (maxToolCalls && toolsRun + toolCalls.length > maxToolCalls) return stop(`the tool call limit (${maxToolCalls}) was reached`)
    toolsRun += toolCalls.length
    const results = await Promise.all(toolCalls.map(async (c) => {
      const tool = tools.find((t) => t.name === c.name)
      const end = (r: ToolResultPart) => { emit({ type: 'tool_end', runId, toolCallId: c.id, ok: !r.isError, result: r.content }); return r }
      emit({ type: 'tool_start', runId, toolCallId: c.id, name: c.name, label: tool?.label, kind: tool?.kind, args: c.args })
      return end(await (async () => {
      if (!tool) return { type: 'tool_result' as const, callId: c.id, content: `Unknown tool: ${c.name}`, isError: true }
      const allowed = tool.retries ?? DEFAULT_TOOL_RETRIES
      if ((failures.get(c.name) ?? 0) > allowed) {
        return { type: 'tool_result' as const, callId: c.id, content: `The tool ${c.name} has failed too many times and is switched off for this task. Answer without it.`, isError: true }
      }
      try {
        const content = await tool.run(c.args, { runId: opts.meta?.runId ?? '', toolCallId: c.id })
        return { type: 'tool_result' as const, callId: c.id, content }
      } catch (e) {
        const n = (failures.get(c.name) ?? 0) + 1
        failures.set(c.name, n)
        const left = allowed + 1 - n
        const note = left > 0 ? ` You may try again (${left} ${left === 1 ? 'try' : 'tries'} left).` : ' This tool is now switched off for this task.'
        return { type: 'tool_result' as const, callId: c.id, content: `Error: ${(e as Error).message}.${note}`, isError: true }
      }
      })())
    }))
    messages.push({ role: 'user', parts: results })
  }
  return stop(`the API call limit (${maxCalls}) was reached`)
}
