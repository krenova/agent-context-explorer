import { describe, expect, it } from 'vitest'
import { runWorkflow } from '../agents/workflow'
import { buildSession, parseSession } from '../session/io'
import { validate, workflowFromGraph } from '../setup/derive'
import type { GNode } from '../setup/types'
import { migrateSession, unify } from '../setup/unify'
import { applyLive, emptyLive } from '../tracing/live'

const reply = (text: string) => ({ choices: [{ finish_reason: 'stop', message: { content: text } }], usage: { prompt_tokens: 10, completion_tokens: 5 } })
function provider(texts: string[]) {
  let i = 0
  const bodies: string[] = []
  const fetchImpl = (async (_u: string, init?: RequestInit) => { bodies.push(String(init?.body)); return new Response(JSON.stringify(reply(texts[i++] ?? 'extra')), { status: 200, headers: { 'content-type': 'application/json' } }) }) as unknown as typeof fetch
  return { fetchImpl, bodies }
}
const ctx = (fetchImpl: typeof fetch) => ({
  conn: { protocol: 'openai-chat' as const, baseUrl: 'https://x.invalid/v1', apiKey: 'k', stream: false }, model: 'm', fetchImpl,
  mcpPool: new Map(), taskMemory: new Map(), warnings: [] as string[], onCall: () => {},
})

/** An orchestrator setup as older versions saved it. */
const old = (): GNode[] => [
  { id: 'user', kind: 'user', title: 'User', desc: '', x: 40, y: 260 },
  { id: 'orch', kind: 'orch' as GNode['kind'], title: 'Orchestrator', desc: '', body: 'Be brief.', x: 380, y: 260, memory: { strategy: 'last_n', turns: 2, tokens: 8000, betweenTasks: 'fresh', rememberTasks: 3 } },
  { id: 'T1', kind: 'tool', title: 'Clock', desc: '', builtin: 'get_current_time', parent: 'orch', x: 380, y: 60 },
]

describe('one kind of canvas', () => {
  it('turns an old orchestrator into an agent node between Start and End', () => {
    const g = unify(old())
    const orch = g.find((n) => n.id === 'orch')!
    expect(orch.kind).toBe('step')
    expect(orch.memory?.strategy).toBe('last_n')
    const end = g.find((n) => n.kind === 'end')!
    expect(g.find((n) => n.kind === 'user')!.next?.map((l) => l.to)).toEqual(['orch'])
    expect(orch.next?.map((l) => l.to)).toEqual([end.id])
    expect(validate(g)).toEqual([])
    expect(unify(g)).toEqual(g)
  })
  it('turns "sees only this turn" into the memory choice "nothing"', () => {
    const g = unify([{ id: 'user', kind: 'user', title: 'You', desc: '', x: 0, y: 0, next: [{ id: 'L1', to: 'P1' }] },
      { id: 'P1', kind: 'step', title: 'Check', desc: '', x: 0, y: 0, sees: 'turn', next: [{ id: 'L1', to: 'E' }] },
      { id: 'E', kind: 'end', title: 'End', desc: '', x: 0, y: 0 }])
    expect(g[1].memory?.strategy).toBe('none')
    expect(g[1].sees).toBeUndefined()
  })
  it('opens an old session: the history becomes the agent node’s memory', () => {
    const h = [{ role: 'user' as const, parts: [{ type: 'text' as const, text: 'hi' }] }]
    const s = migrateSession({ setup: old(), history: h })
    expect(s.memories).toEqual({ orch: h })
    expect(s.setup.some((n) => n.kind === 'end')).toBe(true)
    const file = parseSession(buildSession({ setup: old(), turns: [], history: h }))
    expect(file.setup.length).toBe(3)
    const again = parseSession(buildSession({ setup: unify(old()), turns: [], history: h, memories: { orch: h } }))
    expect(again.memories).toEqual({ orch: h })
  })
  it('an agent node remembers its own earlier exchanges, as its memory setting allows', async () => {
    const g = unify(old()).filter((n) => n.kind !== 'tool').map((n) => (n.id === 'orch' ? { ...n, memory: { ...n.memory!, strategy: 'all' as const }, formatHint: false } : n))
    const wf = workflowFromGraph(g)!
    const p = provider(['first answer', 'second answer'])
    const r1 = await runWorkflow(wf, ctx(p.fetchImpl), { userText: 'my name is Ada' })
    const r2 = await runWorkflow(wf, ctx(p.fetchImpl), { userText: 'what is my name?', memories: r1.memories })
    expect(p.bodies[1]).toContain('my name is Ada')
    expect(p.bodies[1]).toContain('first answer')
    expect(r2.memories.orch).toHaveLength(4)
    const none = workflowFromGraph(g.map((n) => (n.id === 'orch' ? { ...n, memory: { ...n.memory!, strategy: 'none' as const } } : n)))!
    const q = provider(['a', 'b'])
    const s1 = await runWorkflow(none, ctx(q.fetchImpl), { userText: 'my name is Ada' })
    await runWorkflow(none, ctx(q.fetchImpl), { userText: 'what is my name?', memories: s1.memories })
    expect(q.bodies[1]).not.toContain('my name is Ada')
  })
  it('streams the running agent node’s text as the answer, not a sub-agent’s', () => {
    let s = emptyLive()
    s = applyLive(s, { type: 'flow_start', runId: 'flow:P1#1', nodeId: 'P1', name: 'P1', kind: 'step', n: 1 })
    s = applyLive(s, { type: 'call_start', callId: 'c1', meta: { agentId: 'P1', agentName: 'P1', runId: 'P1#1', parentRunId: 'flow:P1#1', parentToolCallId: 'step:user' } })
    s = applyLive(s, { type: 'call_start', callId: 'c2', meta: { agentId: 'A1', agentName: 'A1', runId: 'A1#2', parentRunId: 'P1#1', parentToolCallId: 'd1' } })
    s = applyLive(s, { type: 'delta', callId: 'c2', delta: { kind: 'text', text: 'sub ' } })
    s = applyLive(s, { type: 'delta', callId: 'c1', delta: { kind: 'text', text: 'answer' } })
    expect(s.draft).toBe('answer')
  })
})
