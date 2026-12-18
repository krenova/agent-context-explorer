// The smallest useful agent loop: call the model, run any tool calls, send the results back,
// repeat until the model stops or a limit is hit. Every API call is recorded.
import { callModel, type CallRecord, type Connection, type Message, type ModelRequest, type ModelSettings, type ToolDef } from './providers'

export interface LoopTool extends ToolDef {
  run(args: Record<string, unknown>): Promise<string>
}

export interface LoopResult {
  messages: Message[]
  calls: CallRecord[]
  output: string
  stoppedBy: 'done' | 'limit' | 'error'
}

export async function runLoop(opts: {
  conn: Connection
  model: string
  system?: string
  history: Message[]
  userText: string
  tools?: LoopTool[]
  settings?: ModelSettings
  maxApiCalls?: number
  fetchImpl?: typeof fetch
  signal?: AbortSignal
}): Promise<LoopResult> {
  const tools = opts.tools ?? []
  const messages: Message[] = [...opts.history, { role: 'user', parts: [{ type: 'text', text: opts.userText }] }]
  const calls: CallRecord[] = []
  const max = opts.maxApiCalls ?? 8
  while (calls.length < max) {
    const req: ModelRequest = {
      model: opts.model, system: opts.system, messages: [...messages],
      tools: tools.map(({ name, description, parameters }) => ({ name, description, parameters })),
      settings: opts.settings,
    }
    const rec = await callModel(opts.conn, req, { fetchImpl: opts.fetchImpl, signal: opts.signal })
    calls.push(rec)
    if (!rec.response) return { messages, calls, output: '', stoppedBy: 'error' }
    messages.push({ role: 'assistant', parts: rec.response.parts })
    const toolCalls = rec.response.parts.filter((p) => p.type === 'tool_call')
    if (!toolCalls.length) {
      const output = rec.response.parts.filter((p) => p.type === 'text').map((p) => p.text).join('')
      return { messages, calls, output, stoppedBy: 'done' }
    }
    const results = await Promise.all(toolCalls.map(async (c) => {
      const tool = tools.find((t) => t.name === c.name)
      if (!tool) return { type: 'tool_result' as const, callId: c.id, content: `Unknown tool: ${c.name}`, isError: true }
      try {
        return { type: 'tool_result' as const, callId: c.id, content: await tool.run(c.args) }
      } catch (e) {
        return { type: 'tool_result' as const, callId: c.id, content: `Error: ${(e as Error).message}`, isError: true }
      }
    }))
    messages.push({ role: 'user', parts: results })
  }
  return { messages, calls, output: '', stoppedBy: 'limit' }
}
