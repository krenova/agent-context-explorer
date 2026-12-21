// Memory: what an agent still sees from earlier turns. Applied to the history just before a run.
// Whole turns are kept or dropped, so a tool call is never separated from its result.
import { callModel, type CallRecord, type Connection, type Message, type ModelSettings } from '../providers'
import type { MemorySettings } from '../setup/types'

/** A turn starts at a user message that carries text (not one that only carries tool results). */
export function splitTurns(messages: Message[]): Message[][] {
  const turns: Message[][] = []
  for (const m of messages) {
    const startsTurn = m.role === 'user' && m.parts.some((p) => p.type === 'text')
    if (startsTurn || !turns.length) turns.push([m])
    else turns[turns.length - 1].push(m)
  }
  return turns
}

export const estimateMessageTokens = (m: Message[]) => Math.ceil(JSON.stringify(m).length / 4)

export interface PreparedHistory {
  messages: Message[]
  /** Shown in the inspector when something was dropped or summarised. */
  note?: string
  /** The call that produced a summary, if one was made. */
  summaryCall?: CallRecord
}

export interface SummariseContext {
  conn: Connection
  model: string
  settings?: ModelSettings
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}

const SUMMARY_SYSTEM = 'You compress a conversation so an assistant can carry on from it. Write a short factual summary of what was asked, what was found and any decisions or numbers that matter. No preamble.'

export async function prepareHistory(history: Message[], mem: MemorySettings, sum?: SummariseContext): Promise<PreparedHistory> {
  const turns = splitTurns(history)
  const total = history.length
  const count = (t: Message[][]) => t.reduce((n, x) => n + x.length, 0)
  const keepLast = Math.max(1, mem.turns)
  const done = (kept: Message[][], label: string): PreparedHistory => ({
    messages: kept.flat(),
    note: count(kept) < total ? `${label}: kept ${count(kept)} of ${total} earlier messages` : undefined,
  })

  if (mem.strategy === 'none') return { messages: [], note: total ? `Memory (only this message): ${total} earlier messages left out` : undefined }
  if (mem.strategy === 'last_n') return done(turns.slice(-keepLast), `Memory (last ${keepLast} turns)`)

  if (mem.strategy === 'token_budget') {
    const kept: Message[][] = []
    let used = 0
    for (const t of [...turns].reverse()) {
      const cost = estimateMessageTokens(t)
      if (kept.length && used + cost > mem.tokens) break
      kept.unshift(t); used += cost
    }
    return done(kept, `Memory (budget ≈${mem.tokens.toLocaleString()} tokens)`)
  }

  if (mem.strategy === 'summarise' && turns.length > keepLast && sum) {
    const old = turns.slice(0, -keepLast).flat()
    const recent = turns.slice(-keepLast)
    const transcript = JSON.stringify(old)
    const rec = await callModel(sum.conn, {
      model: sum.model, system: SUMMARY_SYSTEM, settings: sum.settings,
      messages: [{ role: 'user', parts: [{ type: 'text', text: `Summarise this conversation (JSON messages):\n\n${transcript}` }] }],
    }, { fetchImpl: sum.fetchImpl, signal: sum.signal })
    const text = rec.response?.parts.flatMap((p) => (p.type === 'text' ? [p.text] : [])).join('').trim()
    if (!text) return { messages: history, note: 'Memory (summarise): the summary call failed, so the full history was kept', summaryCall: rec }
    const summary: Message = { role: 'user', parts: [{ type: 'text', text: `Summary of the earlier conversation: ${text}` }] }
    const ack: Message = { role: 'assistant', parts: [{ type: 'text', text: 'Understood.' }] }
    return {
      messages: [summary, ack, ...recent.flat()],
      note: `Memory (summarise, last ${keepLast} turns kept): ${old.length} earlier messages replaced by a summary`,
      summaryCall: rec,
    }
  }
  return { messages: history }
}
