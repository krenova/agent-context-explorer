// Splits one API call into the components the inspector shows. Pure functions, no React.
import type { CallRecord, Message, ToolCallPart, ToolResultPart } from '../providers'

export type ComponentKind = 'system' | 'tools' | 'history' | 'memory' | 'user' | 'knowledge' | 'tool' | 'response' | 'error'

export interface Component {
  id: string
  kind: ComponentKind
  title: string
  /** Where it sits in the request, e.g. messages[2–3]. */
  field: string
  /** Text shown when the component is opened. */
  content: string
  /** Rough estimate (characters / 4); the provider's real count is only given per call. */
  tokens: number
  /** Not present in the previous API call of the same run. */
  isNew: boolean
}

const json = (v: unknown) => JSON.stringify(v, null, 2)
export const estimateTokens = (s: string) => Math.ceil(s.length / 4)

function range(a: number, b: number) {
  return a === b ? `messages[${a}]` : `messages[${a}–${b}]`
}

export function buildComponents(call: CallRecord, prev: CallRecord | undefined, historyLen: number): Component[] {
  const req = call.request
  const msgs: Message[] = req.messages
  const seen = prev ? prev.request.messages.length : 0
  const first = !prev
  const out: Component[] = []
  const add = (c: Omit<Component, 'tokens'>) => out.push({ ...c, tokens: estimateTokens(c.content) })

  if (req.system) {
    add({ id: 'system', kind: 'system', title: 'System instructions', field: 'system', content: req.system, isNew: first })
  }
  if (req.tools?.length) {
    add({ id: 'tools', kind: 'tools', title: `Tool definitions (${req.tools.length})`, field: 'tools', content: json(req.tools), isNew: first })
  }
  if (call.meta?.memoryNote) {
    add({ id: 'memory', kind: 'memory', title: 'History trimmed by memory', field: 'memory', content: call.meta.memoryNote, isNew: first })
  }
  if (historyLen > 0) {
    add({
      id: 'history', kind: 'history', title: 'Conversation history (earlier turns)',
      field: range(0, historyLen - 1), content: json(msgs.slice(0, historyLen)), isNew: first,
    })
  }
  const userMsg = msgs[historyLen]
  if (userMsg) {
    const texts = userMsg.parts.flatMap((p) => (p.type === 'text' ? [p.text] : []))
    const isKb = (t: string) => t.startsWith('<knowledge name="')
    const title = call.meta?.note ?? (call.meta?.parentToolCallId === 'step:user' || !call.meta?.parentRunId ? 'Your message' : call.meta.parentToolCallId === 'step' ? 'Message from the previous node' : 'Task from its agent node')
    add({ id: 'user', kind: 'user', title, field: `messages[${historyLen}]`, content: texts.filter((t) => !isKb(t)).join('\n'), isNew: first })
    texts.filter(isKb).forEach((t, i) => {
      add({ id: `knowledge-${i}`, kind: 'knowledge', title: `Knowledge injected: ${t.match(/^<knowledge name="([^"]*)"/)?.[1] ?? ''}`, field: `messages[${historyLen}]`, content: t, isNew: first })
    })
  }

  // Each earlier assistant message with tool calls, paired with the results that followed it.
  for (let k = historyLen + 1; k < msgs.length; k++) {
    const m = msgs[k]
    if (m.role !== 'assistant') continue
    const calls = m.parts.filter((p): p is ToolCallPart => p.type === 'tool_call')
    const next = msgs[k + 1]
    const results: ToolResultPart[] = next?.role === 'user' ? next.parts.filter((p): p is ToolResultPart => p.type === 'tool_result') : []
    const thinking = m.parts.flatMap((p) => (p.type === 'thinking' ? [p.text] : [])).join('\n')
    const text = m.parts.flatMap((p) => (p.type === 'text' ? [p.text] : [])).join('\n')
    for (const c of calls) {
      const r = results.find((x) => x.callId === c.id)
      add({
        id: `tool-${k}-${c.id}`, kind: 'tool', title: `Tool call and result: ${c.name}`, field: range(k, k + 1),
        content: json({
          ...(thinking ? { reasoning_before_call: thinking } : {}),
          ...(text ? { text_before_call: text } : {}),
          call: { name: c.name, arguments: c.args },
          result: r ? { content: r.content, ...(r.isError ? { is_error: true } : {}) } : null,
        }),
        isNew: k >= seen,
      })
    }
  }

  if (call.response) {
    add({
      id: 'response', kind: 'response', title: 'Response',
      field: `finish: ${call.response.rawFinishReason ?? 'unknown'}`, content: json(call.response.parts), isNew: true,
    })
  } else if (call.error) {
    add({ id: 'error', kind: 'error', title: `Error: ${call.error.kind}`, field: `HTTP ${call.status ?? 'none'}`, content: call.error.message, isNew: true })
  }
  return out
}

/** The exact bytes of the request and the response, for the "as sent" view. Keys are already redacted. */
export function rawViews(call: CallRecord): { id: string; title: string; content: string }[] {
  return [
    { id: 'raw-request', title: `Exact request as sent · POST ${call.wire.url}`, content: json({ headers: call.wire.headers, body: call.wire.body }) },
    { id: 'raw-response', title: call.streamEvents
      ? `Response, rebuilt from ${call.streamEvents} stream events${call.status ? ` · HTTP ${call.status}` : ''}`
      : `Exact response as received${call.status ? ` · HTTP ${call.status}` : ''}`, content: json(call.rawResponse ?? null) },
  ]
}

/** One line saying what an API call did, for the call list. */
export function summarize(call: CallRecord): string {
  if (call.error) return `failed: ${call.error.kind}`
  if (call.meta?.purpose === 'hook_judge') return `judge: ${(call.response?.parts ?? []).flatMap((p) => (p.type === 'text' ? [p.text] : [])).join('').slice(0, 60)}`
  if (call.meta?.purpose === 'memory_summary') return 'summary of earlier turns'
  if (call.meta?.purpose === 'route') return `route: ${(call.response?.parts ?? []).flatMap((p) => (p.type === 'text' ? [p.text] : [])).join('').trim().slice(0, 40)}`
  const parts = call.response?.parts ?? []
  const tools = parts.filter((p): p is ToolCallPart => p.type === 'tool_call')
  if (tools.length) return `calls ${tools.map((t) => t.name).join(', ')}`
  return 'final answer'
}
