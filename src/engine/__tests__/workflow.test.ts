import { describe, expect, it } from 'vitest'
import { pickLink, readRoute, runWorkflow } from '../agents/workflow'
import { edgesOf, linkLabel, tidy, validate, workflowFromGraph } from '../setup/derive'
import type { GNode } from '../setup/types'
import { applyLive, emptyLive, flowPathOf } from '../tracing/live'

const reply = (text: string) => ({ choices: [{ finish_reason: 'stop', message: { content: text } }], usage: { prompt_tokens: 10, completion_tokens: 5 } })
/** A provider that answers with the given texts in order. */
function provider(texts: string[]) {
  let i = 0
  const fetchImpl = (async () => new Response(JSON.stringify(reply(texts[i++] ?? 'extra')), { status: 200, headers: { 'content-type': 'application/json' } })) as unknown as typeof fetch
  return { fetchImpl, used: () => i }
}
const ctxWith = (fetchImpl: typeof fetch) => {
  let live = emptyLive()
  const calls: unknown[] = []
  return {
    ctx: {
      conn: { protocol: 'openai-chat' as const, baseUrl: 'https://x.invalid/v1', apiKey: 'k', stream: false }, model: 'm', fetchImpl,
      mcpPool: new Map(), taskMemory: new Map(), warnings: [] as string[], onCall: (c: unknown) => calls.push(c), onEvent: (e: Parameters<typeof applyLive>[1]) => { live = applyLive(live, e) },
    },
    live: () => live, calls,
  }
}

const loop = (maxSteps = 10): GNode[] => [
  { id: 'user', kind: 'user', title: 'You', desc: '', x: 0, y: 0, maxSteps, next: [{ id: 'L1', to: 'A' }] },
  { id: 'A', kind: 'step', title: 'A', desc: '', x: 0, y: 0, body: 'a', next: [{ id: 'L1', to: 'B' }] },
  { id: 'B', kind: 'step', title: 'B', desc: '', x: 0, y: 0, body: 'b', next: [{ id: 'L1', to: 'E', when: { check: 'contains', value: 'OK' } }, { id: 'L2', to: 'A' }] },
  { id: 'E', kind: 'end', title: 'End', desc: '', x: 0, y: 0 },
]

describe('workflows', () => {
  it('follows arrows, loops while the condition fails, and ends', async () => {
    const p = provider(['draft 1', 'no', 'draft 2', 'ok'])
    const t = ctxWith(p.fetchImpl)
    const r = await runWorkflow(workflowFromGraph(loop())!, t.ctx, { userText: 'hi', history: [] })
    expect(r.stoppedBy).toBe('done')
    expect(r.path).toEqual(['user', 'A', 'B', 'A', 'B', 'E'])
    expect(r.output).toBe('ok')
    expect(flowPathOf(t.live().steps)).toEqual(['A', 'B', 'A', 'B'])
    expect(t.live().steps.filter((s) => s.kind === 'flow').map((s) => s.title)).toEqual(['1 · Step: A', '2 · Step: B', '3 · Step: A', '4 · Step: B'])
  })
  it('stops at the step cap', async () => {
    const p = provider(Array(20).fill('no'))
    const r = await runWorkflow(workflowFromGraph(loop(3))!, ctxWith(p.fetchImpl).ctx, { userText: 'hi', history: [] })
    expect(r.stoppedBy).toBe('limit')
    expect(r.limitReason).toMatch(/3 steps/)
    expect(p.used()).toBe(3)
    expect(r.messages).toEqual([])
  })
  it('stops with a clear error when no arrow fits', async () => {
    const g = loop()
    g[2].next = [{ id: 'L1', to: 'E', when: { check: 'contains', value: 'OK' } }]
    const r = await runWorkflow(workflowFromGraph(g)!, ctxWith(provider(['x', 'nope']).fetchImpl).ctx, { userText: 'hi', history: [] })
    expect(r.stoppedBy).toBe('error')
    expect(r.limitReason).toMatch(/No arrow out of B/)
  })
  it('a router picks a route by name, case-insensitively, with a fallback', () => {
    const router: GNode = { id: 'R', kind: 'router', title: 'R', desc: '', x: 0, y: 0, next: [
      { id: 'L1', to: 'A', route: 'maths' }, { id: 'L2', to: 'B', route: 'writing' }, { id: 'L3', to: 'C' },
    ] }
    expect(readRoute(router, 'Maths')?.to).toBe('A')
    expect(readRoute(router, 'route: writing.')?.to).toBe('B')
    expect(readRoute(router, 'something else')?.to).toBe('C')
  })
  it('conditions are checked before the default arrow, whatever the order', () => {
    const n: GNode = { id: 'S', kind: 'step', title: 'S', desc: '', x: 0, y: 0, next: [{ id: 'L1', to: 'X' }, { id: 'L2', to: 'Y', when: { check: 'longer_than', value: '3' } }] }
    expect(pickLink(n, 'long text')?.to).toBe('Y')
    expect(pickLink(n, 'ab')?.to).toBe('X')
    expect(linkLabel(n, n.next![0])).toBe('otherwise')
    expect(linkLabel(n, n.next![1])).toBe('if it is longer than 3 chars')
  })
  it('validates a workflow and draws one-way arrows', () => {
    expect(validate(loop())).toEqual([])
    const bad = loop().filter((n) => n.id !== 'E')
    expect(validate(bad).join(' ')).toMatch(/no End/)
    const g = loop()
    g[1].next = []
    expect(validate(g).join(' ')).toMatch(/A has no arrow out/)
    const flows = edgesOf(loop()).filter((e) => e.kind === 'flow')
    expect(flows).toHaveLength(4)
    expect(flows.every((e) => e.arrows === 'forward')).toBe(true)
    const laid = tidy(loop())
    expect(laid.find((n) => n.id === 'user')!.x).toBeLessThan(laid.find((n) => n.id === 'A')!.x)
    expect(laid.find((n) => n.id === 'E')!.x).toBeGreaterThan(laid.find((n) => n.id === 'B')!.x)
  })
})
