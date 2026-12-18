// OpenAI Chat Completions format. Also used by MiniMax (api.minimax.io/v1),
// OpenRouter, Ollama and most other "OpenAI-compatible" services.
import type {
  Connection, Message, ModelRequest, ModelResponse, ProtocolAdapter, ToolCallPart, WireRequest,
} from './types'
import { joinUrl, parseArgs } from './util'

type WireMsg = Record<string, unknown>

export function messagesToWire(system: string | undefined, messages: Message[]): WireMsg[] {
  const out: WireMsg[] = []
  if (system) out.push({ role: 'system', content: system })
  for (const m of messages) {
    if (m.role === 'user') {
      // Tool results become one role:"tool" message each; text becomes a user message.
      for (const p of m.parts) {
        if (p.type === 'tool_result') out.push({ role: 'tool', tool_call_id: p.callId, content: p.content })
      }
      const text = m.parts.filter((p) => p.type === 'text').map((p) => p.text).join('\n')
      if (text) out.push({ role: 'user', content: text })
    } else {
      const text = m.parts.filter((p) => p.type === 'text').map((p) => p.text).join('')
      const thinking = m.parts.filter((p) => p.type === 'thinking').map((p) => p.text).join('')
      const calls = m.parts.filter((p): p is ToolCallPart => p.type === 'tool_call')
      const msg: WireMsg = { role: 'assistant', content: text || null }
      // MiniMax asks for reasoning_content to be passed back with tool calls.
      if (thinking) msg.reasoning_content = thinking
      if (calls.length) {
        msg.tool_calls = calls.map((c) => ({
          id: c.id,
          type: 'function',
          function: { name: c.name, arguments: c.rawArgs ?? JSON.stringify(c.args) },
        }))
      }
      out.push(msg)
    }
  }
  return out
}

function toWire(conn: Connection, req: ModelRequest): WireRequest {
  const body: Record<string, unknown> = {
    model: req.model,
    messages: messagesToWire(req.system, req.messages),
  }
  if (req.tools?.length) {
    body.tools = req.tools.map((t) => ({
      type: 'function',
      function: { name: t.name, description: t.description, parameters: t.parameters },
    }))
  }
  if (req.settings?.maxTokens != null) body.max_tokens = req.settings.maxTokens
  if (req.settings?.temperature != null) body.temperature = req.settings.temperature
  return {
    url: joinUrl(conn.baseUrl, '/chat/completions'),
    headers: { 'content-type': 'application/json', authorization: `Bearer ${conn.apiKey}` },
    body,
  }
}

interface WireResponse {
  model?: string
  choices?: {
    finish_reason?: string | null
    message?: {
      content?: string | null
      reasoning_content?: string | null
      tool_calls?: { id: string; function: { name: string; arguments: string } }[]
    }
  }[]
  usage?: { prompt_tokens?: number; completion_tokens?: number }
}

function fromWire(json: unknown): ModelResponse {
  const r = json as WireResponse
  const choice = r.choices?.[0]
  if (!choice?.message) throw new Error('Response has no choices[0].message')
  const msg = choice.message
  const parts: ModelResponse['parts'] = []
  if (msg.reasoning_content) parts.push({ type: 'thinking', text: msg.reasoning_content })
  if (msg.content) parts.push({ type: 'text', text: msg.content })
  for (const c of msg.tool_calls ?? []) {
    parts.push({
      type: 'tool_call', id: c.id, name: c.function.name,
      args: parseArgs(c.function.arguments), rawArgs: c.function.arguments,
    })
  }
  const raw = choice.finish_reason ?? null
  return {
    parts,
    rawFinishReason: raw,
    finishReason: raw === 'stop' ? 'stop' : raw === 'tool_calls' ? 'tool_calls' : raw === 'length' ? 'length' : 'other',
    usage: { inputTokens: r.usage?.prompt_tokens ?? 0, outputTokens: r.usage?.completion_tokens ?? 0 },
    model: r.model ?? '',
  }
}

export const openaiChat: ProtocolAdapter = { protocol: 'openai-chat', toWire, fromWire }
