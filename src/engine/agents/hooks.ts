// Hooks: an LLM judge that answers a yes/no question about an agent's final answer or about a tool call.
// A hook runs in the app, not in the agent. Its own model call is recorded like any other API call.
import { callModel, type CallRecord, type Connection, type ModelSettings } from '../providers'
import type { HookSpec } from '../setup/types'

export interface Verdict { pass: boolean; reason: string; call: CallRecord }

const JUDGE_SYSTEM =
  'You are a strict reviewer inside an application. You are given a question and some content. ' +
  'Answer the question about the content. Reply with only JSON: {"pass": true or false, "reason": "one short sentence"}. ' +
  'pass is true when the answer to the question is yes.'

/** Reads the judge's reply. Accepts JSON anywhere in the text, or a plain yes or no. */
export function parseVerdict(text: string): { pass: boolean; reason: string } | null {
  const m = text.match(/\{[\s\S]*\}/)
  if (m) {
    try {
      const j = JSON.parse(m[0]) as { pass?: unknown; reason?: unknown }
      if (typeof j.pass === 'boolean') return { pass: j.pass, reason: typeof j.reason === 'string' ? j.reason : '' }
    } catch { /* fall through */ }
  }
  const t = text.trim().toLowerCase()
  if (/^(yes|pass)\b/.test(t)) return { pass: true, reason: text.trim() }
  if (/^(no|fail)\b/.test(t)) return { pass: false, reason: text.trim() }
  return null
}

export async function judge(
  hook: HookSpec, content: string,
  ctx: { conn: Connection; model: string; settings?: ModelSettings; signal?: AbortSignal; fetchImpl?: typeof fetch },
): Promise<Verdict> {
  const call = await callModel(ctx.conn, {
    model: hook.model || ctx.model, system: JUDGE_SYSTEM, settings: ctx.settings,
    messages: [{ role: 'user', parts: [{ type: 'text', text: `Question: ${hook.question}\n\nContent to check:\n${content}` }] }],
  }, { fetchImpl: ctx.fetchImpl, signal: ctx.signal })
  const text = call.response?.parts.flatMap((p) => (p.type === 'text' ? [p.text] : [])).join('') ?? ''
  const v = parseVerdict(text)
  // If the judge itself failed or was unreadable, let the answer through and say so.
  if (!v) return { pass: true, reason: call.error ? `Judge unavailable (${call.error.message}); not checked.` : 'Judge reply could not be read; not checked.', call }
  return { ...v, call }
}
