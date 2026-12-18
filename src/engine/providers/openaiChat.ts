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
      const thinkingParts = m.parts.filter((p) => p.type === 'thinking')
      const thinking = thinkingParts.map((p) => p.text).join('')
      const calls = m.parts.filter((p): p is ToolCallPart => p.type === 'tool_call')
      const msg: WireMsg = { role: 'assistant', content: text || null }
      // Reasoning goes back the way it arrived: MiniMax wants reasoning_content, OpenRouter wants reasoning_details.
      const details = thinkingParts.find((p) => p.details)?.details
      if (details) msg.reasoning_details = details
      else if (thinking && thinkingParts[0]?.field !== 'reasoning') msg.reasoning_content = thinking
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
  if (req.settings?.effort) {
    if (conn.effortParam === 'reasoning') body.reasoning = { effort: req.settings.effort }
    else body.reasoning_effort = req.settings.effort
  }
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
      reasoning?: string | null
      reasoning_details?: unknown[]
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
  const details = Array.isArray(msg.reasoning_details) && msg.reasoning_details.length ? msg.reasoning_details : undefined
  if (msg.reasoning_content) parts.push({ type: 'thinking', text: msg.reasoning_content, field: 'reasoning_content' })
  else if (msg.reasoning || details) parts.push({ type: 'thinking', text: msg.reasoning ?? '', field: 'reasoning', details })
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
