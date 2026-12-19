// Replays a preset's recorded example through the real engine. The only fake part is the provider:
// it returns the scripted replies in order. Tools, skills, knowledge search and hooks all really run,
// so the turns look exactly like ones made with a key.
import { runAgent } from '../agents/build'
import { prepareHistory } from '../agents/memory'
import type { CallRecord, Connection, Message } from '../providers'
import { specFromGraph } from '../setup/derive'
import type { GNode } from '../setup/types'
import { applyLive, emptyLive } from '../tracing/live'
import type { Turn } from '../tracing/model'
import type { SampleScript, ScriptedReply } from './presets'

/** Shown as the provider in the inspector, so nobody mistakes a recorded example for a live call. */
export const SAMPLE_URL = 'https://recorded-example.invalid/v1'
export const SAMPLE_MODEL = 'recorded-example'

export class ScriptMismatch extends Error {}

/** Turns a scripted reply into the stream a provider would send, so thinking shows up as steps. */
function toSse(reply: ScriptedReply): string {
  const choice = (reply.choices as { finish_reason: string; message: { content: string | null; reasoning_content?: string; tool_calls?: { id: string; function: { name: string; arguments: string } }[] } }[])[0]
  const m = choice.message
  const ev: unknown[] = []
  const words = (t: string) => t.match(/\S+\s*/g) ?? []
  for (const w of words(m.reasoning_content ?? '')) ev.push({ model: SAMPLE_MODEL, choices: [{ index: 0, delta: { reasoning_content: w } }] })
  for (const w of words(m.content ?? '')) ev.push({ model: SAMPLE_MODEL, choices: [{ index: 0, delta: { content: w } }] })
  for (const [i, tc] of (m.tool_calls ?? []).entries()) ev.push({ model: SAMPLE_MODEL, choices: [{ index: 0, delta: { tool_calls: [{ index: i, id: tc.id, type: 'function', function: tc.function }] } }] })
  ev.push({ model: SAMPLE_MODEL, choices: [{ index: 0, delta: {}, finish_reason: choice.finish_reason }] })
  ev.push({ model: SAMPLE_MODEL, choices: [], usage: reply.usage })
  return ev.map((e) => `data: ${JSON.stringify(e)}\n\n`).join('') + 'data: [DONE]\n\n'
}

export async function replaySample(graph: GNode[], script: SampleScript): Promise<{ turns: Turn[]; history: Message[] }> {
  const spec = specFromGraph(graph)
  if (!spec) throw new ScriptMismatch('The architecture has no orchestrator.')
  const conn: Connection = { protocol: 'openai-chat', baseUrl: SAMPLE_URL, apiKey: '', stream: true }
  const turns: Turn[] = []
  let history: Message[] = []
  let clock = Date.parse('2026-01-12T09:00:00Z')

  for (const [ti, t] of script.turns.entries()) {
    let next = 0
    const fetchImpl = (async () => {
      const body = t.replies[next++]
      if (!body) throw new ScriptMismatch(`Turn ${ti + 1} asked the model more often than the recording has replies.`)
      return new Response(toSse(body), { status: 200, headers: { 'content-type': 'text/event-stream' } })
    }) as unknown as typeof fetch
    const calls: CallRecord[] = []
    const warnings: string[] = []
    let live = emptyLive()
    const ctx = { conn, model: SAMPLE_MODEL, fetchImpl }
    const prep = await prepareHistory(history, spec.memory, ctx)
    const historyLen = prep.messages.length
    const r = await runAgent(spec, {
      ...ctx, mcpPool: new Map(), taskMemory: new Map(), warnings,
      onCall: (c) => calls.push(c), onEvent: (e) => { live = applyLive(live, e) },
    }, { history: prep.messages, userText: t.user, memoryNote: prep.note })
    if (next !== t.replies.length) throw new ScriptMismatch(`Turn ${ti + 1} used ${next} of its ${t.replies.length} recorded replies.`)
    if (r.stoppedBy !== 'done') throw new ScriptMismatch(`Turn ${ti + 1} did not finish (${r.stoppedBy}).`)
    history = [...history, ...r.messages.slice(historyLen)]
    const durationMs = 1200 + calls.length * 900
    clock += 60_000
    turns.push({
      id: clock, n: ti + 1, user: t.user, output: r.output, stoppedBy: r.stoppedBy, calls, historyLen, durationMs, warnings,
      steps: live.steps.map((s) => ({ ...s, status: s.status === 'running' ? 'done' as const : s.status })),
    })
  }
  return { turns, history }
}
