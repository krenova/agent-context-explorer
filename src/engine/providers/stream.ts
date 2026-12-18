// Streaming: the provider sends the answer in small server-sent events as it is written.
// Each adapter's accumulator turns those events back into the same JSON a normal call returns,
// so the inspector and the agent loop do not need to know whether a call was streamed.
import { CallError } from './http'
import type { Protocol } from './types'

/** A piece of the answer, as it arrives. */
export interface StreamDelta {
  kind: 'thinking' | 'text' | 'tool_call'
  text: string
  /** tool_call: the tool's name, once known. */
  name?: string
}

export interface Accumulator {
  /** Feeds one event. Returns the visible pieces it carried. */
  push(event: string, data: unknown): StreamDelta[]
  /** The whole response in the shape a normal (non-streamed) call returns. */
  result(): unknown
}

/** Splits a server-sent event stream into (event, data) pairs. Data lines are joined; "[DONE]" ends it. */
export async function* readSse(body: ReadableStream<Uint8Array>): AsyncGenerator<{ event: string; data: string }> {
  const reader = body.getReader()
  const dec = new TextDecoder()
  let buf = ''
  let event = ''
  let data: string[] = []
  const flush = () => { const out = data.length ? { event: event || 'message', data: data.join('\n') } : null; event = ''; data = []; return out }
  for (;;) {
    const { value, done } = await reader.read()
    if (value) buf += dec.decode(value, { stream: true })
    let i
    while ((i = buf.search(/\r?\n/)) >= 0) {
      const line = buf.slice(0, i)
      buf = buf.slice(buf[i] === '\r' ? i + 2 : i + 1)
      if (line === '') { const ev = flush(); if (ev) yield ev; continue }
      if (line.startsWith(':')) continue
      const c = line.indexOf(':')
      const field = c < 0 ? line : line.slice(0, c)
      const val = c < 0 ? '' : line.slice(c + 1).replace(/^ /, '')
      if (field === 'event') event = val
      else if (field === 'data') data.push(val)
    }
    if (done) { if (buf) data.push(buf.replace(/^data: ?/, '')); const ev = flush(); if (ev) yield ev; return }
  }
}

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null

/** OpenAI Chat Completions chunks: choices[0].delta carries content, reasoning and tool-call fragments. */
function openaiAccumulator(): Accumulator {
  let model = ''
  let finish: string | null = null
  let usage: Obj | undefined
  let content = ''
  let reasoningContent = ''
  let reasoning = ''
  const details: Obj[] = []
  const calls: { id: string; name: string; args: string }[] = []
  return {
    push(_event, d) {
      if (!isObj(d)) return []
      if (isObj(d.error)) throw new CallError('server', String(d.error.message ?? 'The provider reported an error while streaming.'), undefined, d)
      if (typeof d.model === 'string') model = d.model
      if (isObj(d.usage)) usage = d.usage
      const choice = Array.isArray(d.choices) ? d.choices[0] : undefined
      if (!isObj(choice)) return []
      if (typeof choice.finish_reason === 'string') finish = choice.finish_reason
      const delta = isObj(choice.delta) ? choice.delta : {}
      const out: StreamDelta[] = []
      if (typeof delta.reasoning_content === 'string' && delta.reasoning_content) { reasoningContent += delta.reasoning_content; out.push({ kind: 'thinking', text: delta.reasoning_content }) }
      if (typeof delta.reasoning === 'string' && delta.reasoning) { reasoning += delta.reasoning; out.push({ kind: 'thinking', text: delta.reasoning }) }
      if (Array.isArray(delta.reasoning_details)) {
        for (const r of delta.reasoning_details) {
          if (!isObj(r)) continue
          // OpenRouter sends reasoning_details in pieces; pieces with the same index belong together.
          const same = typeof r.index === 'number' ? details.find((x) => x.index === r.index && x.type === r.type) : undefined
          if (same) for (const k of ['text', 'summary', 'data', 'signature']) { if (typeof r[k] === 'string') same[k] = String(same[k] ?? '') + r[k] }
          else details.push({ ...r })
          if (typeof delta.reasoning !== 'string' && typeof r.text === 'string' && r.text) { reasoning += r.text; out.push({ kind: 'thinking', text: r.text }) }
        }
      }
      if (typeof delta.content === 'string' && delta.content) { content += delta.content; out.push({ kind: 'text', text: delta.content }) }
      if (Array.isArray(delta.tool_calls)) {
        for (const t of delta.tool_calls) {
          if (!isObj(t)) continue
          const idx = typeof t.index === 'number' ? t.index : calls.length
          const fn = isObj(t.function) ? t.function : {}
          calls[idx] ??= { id: '', name: '', args: '' }
          const c = calls[idx]
          if (typeof t.id === 'string') c.id = t.id
          if (typeof fn.name === 'string') c.name += fn.name
          if (typeof fn.arguments === 'string') { c.args += fn.arguments; out.push({ kind: 'tool_call', text: fn.arguments, name: c.name }) }
        }
      }
      return out
    },
    result() {
      const message: Obj = { role: 'assistant', content: content || null }
      if (reasoningContent) message.reasoning_content = reasoningContent
      if (reasoning) message.reasoning = reasoning
      if (details.length) message.reasoning_details = details
      const tc = calls.filter(Boolean)
      if (tc.length) message.tool_calls = tc.map((c) => ({ id: c.id, type: 'function', function: { name: c.name, arguments: c.args } }))
      return { model, choices: [{ index: 0, finish_reason: finish, message }], ...(usage ? { usage } : {}) }
    },
  }
}

/** Anthropic Messages events: message_start, content_block_start/delta/stop, message_delta, message_stop. */
function anthropicAccumulator(): Accumulator {
  let message: Obj = {}
  const blocks: Obj[] = []
  const json: string[] = []
  return {
    push(event, d) {
      if (!isObj(d)) return []
      const type = typeof d.type === 'string' ? d.type : event
      if (type === 'error') throw new CallError('server', String(isObj(d.error) ? d.error.message : 'The provider reported an error while streaming.'), undefined, d)
      if (type === 'message_start' && isObj(d.message)) { message = { ...d.message }; return [] }
      const i = typeof d.index === 'number' ? d.index : -1
      if (type === 'content_block_start' && isObj(d.content_block)) {
        blocks[i] = { ...d.content_block }
        json[i] = ''
        if (d.content_block.type === 'tool_use') return [{ kind: 'tool_call', text: '', name: String(d.content_block.name ?? '') }]
        return []
      }
      if (type === 'content_block_delta' && isObj(d.delta) && blocks[i]) {
        const b = blocks[i]
        const dl = d.delta
        if (dl.type === 'text_delta' && typeof dl.text === 'string') { b.text = String(b.text ?? '') + dl.text; return [{ kind: 'text', text: dl.text }] }
        if (dl.type === 'thinking_delta' && typeof dl.thinking === 'string') { b.thinking = String(b.thinking ?? '') + dl.thinking; return [{ kind: 'thinking', text: dl.thinking }] }
        if (dl.type === 'signature_delta' && typeof dl.signature === 'string') { b.signature = String(b.signature ?? '') + dl.signature; return [] }
        if (dl.type === 'input_json_delta' && typeof dl.partial_json === 'string') { json[i] += dl.partial_json; return [{ kind: 'tool_call', text: dl.partial_json, name: String(b.name ?? '') }] }
        return []
      }
      if (type === 'content_block_stop' && blocks[i]?.type === 'tool_use') {
        try { blocks[i].input = json[i] ? JSON.parse(json[i]) : {} } catch { blocks[i].input = {} }
        return []
      }
      if (type === 'message_delta') {
        if (isObj(d.delta)) message = { ...message, ...d.delta }
        if (isObj(d.usage)) message.usage = { ...(isObj(message.usage) ? message.usage : {}), ...d.usage }
      }
      return []
    },
    result() {
      return { ...message, content: blocks.filter(Boolean) }
    },
  }
}

export function accumulatorFor(protocol: Protocol): Accumulator {
  return protocol === 'anthropic-messages' ? anthropicAccumulator() : openaiAccumulator()
}

/** Asks for a streamed response. OpenAI format also asks for token usage in the last chunk. */
export function streamingBody(protocol: Protocol, body: Record<string, unknown>): Record<string, unknown> {
  return protocol === 'anthropic-messages' ? { ...body, stream: true } : { ...body, stream: true, stream_options: { include_usage: true } }
}
