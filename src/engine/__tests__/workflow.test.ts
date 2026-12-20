import { describe, expect, it } from 'vitest'
import { fillVars, pickLink, readRoute, runWorkflow } from '../agents/workflow'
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
    expect(t.live().steps.filter((s) => s.kind === 'flow').map((s) => s.title)).toEqual(['1 · Agent node: A', '2 · Agent node: B', '3 · Agent node: A', '4 · Agent node: B'])
  })
  it('stops at the step cap', async () => {
    const p = provider(Array(20).fill('no'))
    const r = await runWorkflow(workflowFromGraph(loop(3))!, ctxWith(p.fetchImpl).ctx, { userText: 'hi', history: [] })
    expect(r.stoppedBy).toBe('limit')
    expect(r.limitReason).toMatch(/3 agent nodes and routers/)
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

describe('workflows, phase 2', () => {
  const par = (): GNode[] => [
    { id: 'user', kind: 'user', title: 'You', desc: '', x: 0, y: 0, next: [{ id: 'L1', to: 'F' }] },
    { id: 'F', kind: 'fork', title: 'Parallel', desc: '', x: 0, y: 0, next: [{ id: 'L1', to: 'A' }, { id: 'L2', to: 'B' }] },
    { id: 'A', kind: 'step', title: 'A', desc: '', x: 0, y: 0, body: 'a', next: [{ id: 'L1', to: 'A2' }] },
    { id: 'A2', kind: 'step', title: 'A2', desc: '', x: 0, y: 0, body: 'a2', next: [{ id: 'L1', to: 'J' }] },
    { id: 'B', kind: 'step', title: 'B', desc: '', x: 0, y: 0, body: 'b', saveAs: 'bee', next: [{ id: 'L1', to: 'J' }] },
    { id: 'J', kind: 'join', title: 'Join', desc: '', x: 0, y: 0, saveAs: 'both', next: [{ id: 'L1', to: 'C' }] },
    { id: 'C', kind: 'step', title: 'C', desc: '', x: 0, y: 0, body: 'Saw {{bee}}', input: 'template', inputTemplate: 'Q: {{input}}\n{{both}}', next: [{ id: 'L1', to: 'E' }] },
    { id: 'E', kind: 'end', title: 'End', desc: '', x: 0, y: 0 },
  ]

  it('fills variables, and marks missing ones', () => {
    expect(fillVars('a {{x}} b {{ y }}', { x: '1', y: '2' })).toBe('a 1 b 2')
    expect(fillVars('{{nope}}', {})).toBe('(nope: no value yet)')
  })

  it('runs branches at the same time, joins them labelled, and fills templates', async () => {
    let inFlight = 0, most = 0
    const texts: Record<string, string> = { '"a"': 'from A', '"a2"': 'from A2', '"b"': 'from B' }
    const fetchImpl = (async (_u: string, init?: RequestInit) => {
      inFlight++; most = Math.max(most, inFlight)
      await new Promise((r) => setTimeout(r, 5))
      inFlight--
      const body = String(init?.body)
      const key = Object.keys(texts).find((k) => body.includes(`"content":${k}`) || body.includes(k))
      return new Response(JSON.stringify(reply(key ? texts[key] : 'final')), { status: 200, headers: { 'content-type': 'application/json' } })
    }) as unknown as typeof fetch
    const t = ctxWith(fetchImpl)
    const r = await runWorkflow(workflowFromGraph(par())!, t.ctx, { userText: 'hi', history: [] })
    expect(r.stoppedBy).toBe('done')
    expect(most).toBe(2)
    expect(r.path[0]).toBe('user')
    expect(r.path.slice(-3)).toEqual(['J', 'C', 'E'])
    expect(r.vars.bee).toBe('from B')
    expect(r.vars.both).toContain('A2 wrote:\nfrom A2')
    expect(r.vars.both).toContain('B wrote:\nfrom B')
    const last = JSON.stringify((t.calls.at(-1) as { request: unknown }).request)
    expect(last).toContain('Saw from B')
    expect(last).toContain('Q: hi')
  })

  it('checks forks, joins and variable names', () => {
    expect(validate(par())).toEqual([])
    const g = par().map((n) => (n.id === 'B' ? { ...n, next: [{ id: 'L1', to: 'E' }] } : n))
    expect(validate(g).join(' ')).toMatch(/must lead to a Join/)
    const h = par().map((n) => (n.id === 'C' ? { ...n, body: '{{missing}}' } : n.id === 'J' ? { ...n, saveAs: 'bad name' } : n))
    expect(validate(h).join(' ')).toMatch(/\{\{missing\}\}/)
    expect(validate(h).join(' ')).toMatch(/not a valid variable name/)
  })

  it('lets a step have sub-agents, and lays a join out after its longest branch', () => {
    const g: GNode[] = [...par(),
      { id: 'S', kind: 'agent', title: 'Helper', desc: 'Helps.', x: 0, y: 0, parent: 'A', body: 'help' },
      { id: 'T', kind: 'tool', title: 'Calculator', desc: '', x: 0, y: 0, parent: 'S', builtin: 'calculator' }]
    expect(validate(g)).toEqual([])
    expect(workflowFromGraph(g)!.nodes.A.spec!.subagents.map((s) => s.name)).toEqual(['Helper'])
    const laid = Object.fromEntries(tidy(g).map((n) => [n.id, n]))
    expect(laid.J.x).toBeGreaterThan(laid.A2.x)
    expect(laid.A.x).toBe(laid.B.x)
    expect(laid.S.y).toBeGreaterThan(laid.A.y)
    expect(laid.T.y).toBeGreaterThan(laid.S.y)
  })
})
