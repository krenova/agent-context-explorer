// Anthropic Messages format. Also used by MiniMax (api.minimax.io/anthropic).
import type {
  Connection, Message, ModelRequest, ModelResponse, ProtocolAdapter, WireRequest,
} from './types'
import { joinUrl } from './util'

export const ANTHROPIC_VERSION = '2023-06-01'
/** Anthropic requires max_tokens; used when the setup does not give one. */
export const DEFAULT_MAX_TOKENS = 4096

type Block = Record<string, unknown>

export function messagesToWire(messages: Message[]): { role: string; content: Block[] }[] {
  return messages.map((m) => {
    if (m.role === 'user') {
      // Tool results must come first in the user message, before any text.
      const results = m.parts.flatMap((p) =>
        p.type === 'tool_result'
          ? [{ type: 'tool_result', tool_use_id: p.callId, content: p.content, ...(p.isError ? { is_error: true } : {}) }]
          : [])
      const texts = m.parts.flatMap((p) => (p.type === 'text' ? [{ type: 'text', text: p.text }] : []))
      return { role: 'user', content: [...results, ...texts] }
    }
    const content: Block[] = m.parts.map((p) => {
      if (p.type === 'thinking') return { type: 'thinking', thinking: p.text, signature: p.signature ?? '' }
      if (p.type === 'tool_call') return { type: 'tool_use', id: p.id, name: p.name, input: p.args }
      return { type: 'text', text: p.text }
    })
    return { role: 'assistant', content }
  })
}

function toWire(conn: Connection, req: ModelRequest): WireRequest {
  const body: Record<string, unknown> = {
    model: req.model,
    max_tokens: req.settings?.maxTokens ?? DEFAULT_MAX_TOKENS,
    messages: messagesToWire(req.messages),
  }
  if (req.system) body.system = req.system
  if (req.tools?.length) {
    body.tools = req.tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.parameters }))
  }
  if (req.settings?.temperature != null) body.temperature = req.settings.temperature
  const display = req.settings?.thinkingDisplay
  if (req.settings?.thinking === 'disabled') body.thinking = { type: 'disabled' }
  else if (req.settings?.thinking || display) {
    body.thinking = { type: req.settings?.thinking ?? 'adaptive', ...(display ? { display } : {}) }
  }
  if (req.settings?.effort) body.output_config = { effort: req.settings.effort }
  const headers: Record<string, string> =
    conn.headerStyle === 'bearer'
      ? { 'content-type': 'application/json', authorization: `Bearer ${conn.apiKey}` }
      : {
          'content-type': 'application/json',
          'x-api-key': conn.apiKey,
          'anthropic-version': ANTHROPIC_VERSION,
          // Required by Anthropic for calls made straight from a web page (the key is the user's own).
          'anthropic-dangerous-direct-browser-access': 'true',
        }
  return { url: joinUrl(conn.baseUrl, '/v1/messages'), headers, body }
}

interface WireResponse {
  model?: string
  stop_reason?: string | null
  content?: (
    | { type: 'text'; text: string }
    | { type: 'thinking'; thinking: string; signature?: string }
    | { type: 'tool_use'; id: string; name: string; input: Record<string, unknown> }
    | { type: string }
  )[]
  usage?: { input_tokens?: number; output_tokens?: number }
}

function fromWire(json: unknown): ModelResponse {
  const r = json as WireResponse
  if (!Array.isArray(r.content)) throw new Error('Response has no content array')
  const parts: ModelResponse['parts'] = []
  for (const b of r.content) {
    if (b.type === 'text' && 'text' in b) parts.push({ type: 'text', text: b.text })
    else if (b.type === 'thinking' && 'thinking' in b) parts.push({ type: 'thinking', text: b.thinking, signature: b.signature })
    else if (b.type === 'tool_use' && 'input' in b) parts.push({ type: 'tool_call', id: b.id, name: b.name, args: b.input ?? {} })
  }
  const raw = r.stop_reason ?? null
  return {
    parts,
    rawFinishReason: raw,
    finishReason: raw === 'end_turn' || raw === 'stop_sequence' ? 'stop'
      : raw === 'tool_use' ? 'tool_calls' : raw === 'max_tokens' ? 'length' : 'other',
    usage: { inputTokens: r.usage?.input_tokens ?? 0, outputTokens: r.usage?.output_tokens ?? 0 },
    model: r.model ?? '',
  }
}

export const anthropicMessages: ProtocolAdapter = { protocol: 'anthropic-messages', toWire, fromWire }
