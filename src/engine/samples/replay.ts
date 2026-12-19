// Replays a preset's recorded example through the real engine. The only fake part is the provider:
// it returns the scripted replies in order. Tools, skills, knowledge search and hooks all really run,
// so the turns look exactly like ones made with a key.
import { runAgent } from '../agents/build'
import { prepareHistory } from '../agents/memory'
import type { CallRecord, Connection, Message } from '../providers'
import { specFromGraph, workflowFromGraph } from '../setup/derive'
import { runWorkflow } from '../agents/workflow'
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
  const wf = spec ? null : workflowFromGraph(graph)
  if (!spec && !wf) throw new ScriptMismatch('The architecture has no orchestrator and is not a workflow.')
  const conn: Connection = { protocol: 'openai-chat', baseUrl: SAMPLE_URL, apiKey: '', stream: true }
  const turns: Turn[] = []
  let history: Message[] = []
  let clock = Date.parse('2026-01-12T09:00:00Z')

  for (const [ti, t] of script.turns.entries()) {
    let next = 0
    const used = new Set<number>()
    const fetchImpl = (async (_url: string, init?: RequestInit) => {
      // Replies are used in order. A reply with `_for` goes to the first request whose body contains that text,
      // so branches that run at the same time each get their own reply whatever order they ask in.
      const req = typeof init?.body === 'string' ? init.body : ''
      const i = t.replies.findIndex((r, k) => !used.has(k) && (typeof r._for !== 'string' || req.includes(r._for)))
      next++
      if (i >= 0) used.add(i)
      const body = i >= 0 ? t.replies[i] : undefined
      if (!body) throw new ScriptMismatch(`Turn ${ti + 1} asked the model more often than the recording has replies.`)
      // Calls that are not streamed (a router's choice, a judge) get the plain JSON reply.
      const streamed = /"stream"\s*:\s*true/.test(req)
      if (!streamed) return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
      return new Response(toSse(body), { status: 200, headers: { 'content-type': 'text/event-stream' } })
    }) as unknown as typeof fetch
    const calls: CallRecord[] = []
    const warnings: string[] = []
    let live = emptyLive()
    const ctx = { conn, model: SAMPLE_MODEL, fetchImpl }
    const run = { ...ctx, mcpPool: new Map(), taskMemory: new Map(), warnings, onCall: (c: CallRecord) => calls.push(c), onEvent: (e: Parameters<typeof applyLive>[1]) => { live = applyLive(live, e) } }
    let r: { output: string; stoppedBy: Turn['stoppedBy']; limitReason?: string }
    let historyLen = history.length
    if (wf) {
      const w = await runWorkflow(wf, run, { userText: t.user, history })
      if (w.stoppedBy === 'done') history = [...history, ...w.messages]
      r = w
    } else {
      const prep = await prepareHistory(history, spec!.memory, ctx)
      historyLen = prep.messages.length
      const a = await runAgent(spec!, run, { history: prep.messages, userText: t.user, memoryNote: prep.note })
      if (a.stoppedBy === 'done') history = [...history, ...a.messages.slice(historyLen)]
      r = a
    }
    if (next !== t.replies.length) throw new ScriptMismatch(`Turn ${ti + 1} used ${next} of its ${t.replies.length} recorded replies.`)
    if (r.stoppedBy !== 'done') throw new ScriptMismatch(`Turn ${ti + 1} did not finish (${r.stoppedBy}${r.limitReason ? `: ${r.limitReason}` : ''}).`)
    const durationMs = 1200 + calls.length * 900
    clock += 60_000
    turns.push({
      id: clock, n: ti + 1, user: t.user, output: r.output, stoppedBy: r.stoppedBy, calls, historyLen, durationMs, warnings,
      steps: live.steps.map((s) => ({ ...s, status: s.status === 'running' ? 'done' as const : s.status })),
    })
  }
  return { turns, history }
}
