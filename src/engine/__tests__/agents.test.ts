import { describe, expect, it } from 'vitest'
import { runAgent, type RunContext } from '../agents/build'
import { edgesOf, slug, validate } from '../setup/derive'
import { specFromGraph } from './helpers'
import { PRESETS } from '../samples/presets'
import { sampleGraph } from '../setup/sample'
import type { CallRecord, Connection } from '../providers'
import { McpClient } from '../mcp/client'

const conn: Connection = { protocol: 'openai-chat', baseUrl: 'https://x/v1', apiKey: 'k' }
const toolCall = (id: string, name: string, args: object) => ({ choices: [{ finish_reason: 'tool_calls', message: { content: null, tool_calls: [{ id, type: 'function', function: { name, arguments: JSON.stringify(args) } }] } }] })
const say = (text: string) => ({ choices: [{ finish_reason: 'stop', message: { content: text } }] })

function setup(bodies: unknown[]) {
  const seen: any[] = []
  let n = 0
  const fetchImpl = (async (_u: string, init: RequestInit) => {
    seen.push(JSON.parse(init.body as string))
    return new Response(JSON.stringify(bodies[n++]), { status: 200 })
  }) as unknown as typeof fetch
  const calls: CallRecord[] = []
  const ctx: RunContext = { conn, model: 'm', fetchImpl, mcpPool: new Map(), taskMemory: new Map(), onCall: (r) => calls.push(r), warnings: [] }
  return { seen, calls, ctx }
}

describe('graph to agents', () => {
  it('derives the orchestrator, sub-agents, skills, tools and mcp from the sample', () => {
    const spec = specFromGraph(sampleGraph())!
    expect(spec.name).toBe('Orchestrator')
    expect(spec.builtins).toEqual(['get_current_time'])
    expect(spec.skills.map((s) => s.name)).toEqual(['brief_writer'])
    expect(spec.subagents.map((a) => a.toolName)).toEqual(['star_wars_agent', 'maths_agent'])
    expect(spec.subagents[0].mcp[0]).toMatchObject({ name: 'star_wars_mcp', url: 'https://swapi.build/mcp', allow: [] })
    expect(spec.subagents[1].builtins).toEqual(['calculator'])
    expect(validate(sampleGraph())).toEqual([])
    expect(edgesOf(sampleGraph()).map((e) => e.kind).sort()).toEqual(['flow', 'flow', 'mcp', 'skill', 'skill', 'task', 'task', 'tool', 'tool'])
  })
  it('validates', () => {
    const g = sampleGraph().filter((n) => n.kind !== 'end')
    expect(validate(g)).toContain('There is no End.')
    expect(slug('Star Wars agent!')).toBe('star_wars_agent')
  })
})

describe('sub-agents as tools', () => {
  it('delegates, nests the trace and returns only the final answer', async () => {
    const { seen, calls, ctx } = setup([
      toolCall('d1', 'maths_agent', { task: 'compute 6*7' }), // orchestrator call 1
      toolCall('c1', 'calculator', { expression: '6*7' }),    // maths agent call 1
      say('42'),                                              // maths agent call 2
      say('The answer is 42.'),                               // orchestrator call 2
    ])
    const spec = specFromGraph(sampleGraph())!
    const r = await runAgent(spec, ctx, { history: [], userText: 'what is 6*7?' })
    expect(r.output).toBe('The answer is 42.')
    expect(calls.map((c) => `${c.meta!.agentName}`)).toEqual(['Orchestrator', 'Maths agent', 'Maths agent', 'Orchestrator'])
    const sub = calls[1].meta!
    expect(sub.parentRunId).toBe(calls[0].meta!.runId)
    expect(sub.parentToolCallId).toBe('d1')
    expect(sub.historyLen).toBe(0)
    // the sub-agent sees only the task, not the user's message or the orchestrator's history
    expect(seen[1].messages.filter((m: any) => m.role === 'user')[0].content).toBe('compute 6*7')
    expect(seen[1].messages.some((m: any) => m.content === 'what is 6*7?')).toBe(false)
    expect(seen[1].tools.map((t: any) => t.function.name)).toEqual(['calculator'])
    // the orchestrator's next request carries only the sub-agent's final answer
    const toolMsg = seen[3].messages.find((m: any) => m.role === 'tool')
    expect(toolMsg.content).toBe('42')
    expect(seen[0].tools.map((t: any) => t.function.name)).toEqual(['get_current_time', 'load_skill', 'star_wars_agent', 'maths_agent'])
  })

  it('lists skills in the instructions and load_skill returns the text', async () => {
    const { seen, ctx } = setup([toolCall('s1', 'load_skill', { name: 'brief_writer' }), say('done')])
    await runAgent(specFromGraph(sampleGraph())!, ctx, { history: [], userText: 'brief please' })
    expect(seen[0].messages[0].content).toContain('- brief_writer: Write answers as a two-line brief.')
    expect(seen[1].messages.find((m: any) => m.role === 'tool').content).toContain('exactly two lines')
  })

  it('turns a failing sub-agent into a tool error the orchestrator can see', async () => {
    const seen: any[] = []
    let n = 0
    const fetchImpl = (async (_u: string, init: RequestInit) => {
      seen.push(JSON.parse(init.body as string))
      n++
      if (n === 1) return new Response(JSON.stringify(toolCall('d1', 'maths_agent', { task: 't' })), { status: 200 })
      if (n === 2) return new Response(JSON.stringify({ error: { message: 'boom' } }), { status: 500 })
      return new Response(JSON.stringify(say('sorry')), { status: 200 })
    }) as unknown as typeof fetch
    const ctx: RunContext = { conn, model: 'm', fetchImpl, mcpPool: new Map(), taskMemory: new Map(), onCall: () => {}, warnings: [] }
    const r = await runAgent(specFromGraph(sampleGraph())!, ctx, { history: [], userText: 'x' })
    expect(r.output).toBe('sorry')
    expect(seen[2].messages.find((m: any) => m.role === 'tool').content).toMatch(/Maths agent failed: 500: boom/)
  })
})

describe('MCP tools', () => {
  it('exposes mcp tools with a server prefix, honours the allow list and calls through', async () => {
    const fake = {
      connect: async () => {}, listTools: async () => [
        { name: 'sw_search', description: 'search', inputSchema: { type: 'object' } },
        { name: 'sw_random', description: 'random', inputSchema: { type: 'object' } }],
      callTool: async (name: string, args: unknown) => ({ text: `${name}:${JSON.stringify(args)}`, isError: false, raw: {} }),
    } as unknown as McpClient
    const g = sampleGraph().map((n) => (n.id === 'M1' ? { ...n, allow: 'sw_search' } : n))
    const spec = specFromGraph(g)!
    const { seen, ctx } = setup([toolCall('d1', 'star_wars_agent', { task: 'who is luke' }), toolCall('m1', 'star_wars_mcp__sw_search', { query: 'luke' }), say('Luke'), say('It is Luke.')])
    ctx.mcpFactory = () => fake
    const r = await runAgent(spec, ctx, { history: [], userText: 'who is luke' })
    expect(r.output).toBe('It is Luke.')
    expect(seen[1].tools.map((t: any) => t.function.name)).toEqual(['load_skill', 'star_wars_mcp__sw_search'])
    expect(seen[2].messages.find((m: any) => m.role === 'tool').content).toBe('sw_search:{"query":"luke"}')
  })

  it('warns and carries on when the server cannot be reached', async () => {
    const bad = { connect: async () => { throw new Error('no CORS') } } as unknown as McpClient
    const { ctx } = setup([toolCall('d1', 'star_wars_agent', { task: 't' }), say('no tools, sorry'), say('ok')])
    ctx.mcpFactory = () => bad
    await runAgent(specFromGraph(sampleGraph())!, ctx, { history: [], userText: 'x' })
    expect(ctx.warnings[0]).toMatch(/Could not use MCP server "star_wars_mcp": no CORS/)
  })
})

import { tidy, usedNodeIds } from '../setup/derive'

describe('canvas helpers', () => {
  it('finds the nodes used in a turn', async () => {
    const { calls, ctx } = setup([toolCall('d1', 'maths_agent', { task: 't' }), toolCall('c1', 'calculator', { expression: '1+1' }), say('2'), say('two')])
    await runAgent(specFromGraph(sampleGraph())!, ctx, { history: [], userText: 'x' })
    const used = usedNodeIds(sampleGraph(), calls)
    expect([...used].sort()).toEqual(['A2', 'T2', 'orch', 'user'])
  })
  it('tidy gives every node a position and keeps agents apart', () => {
    const t = tidy(sampleGraph())
    const a1 = t.find((n) => n.id === 'A1')!
    const a2 = t.find((n) => n.id === 'A2')!
    expect(Math.abs(a1.y - a2.y)).toBeGreaterThanOrEqual(200)
    expect(new Set(t.map((n) => `${n.x},${n.y}`)).size).toBe(t.length)
  })
})

import { freeSpot, NODE_H, NODE_W } from '../setup/derive'
import type { GNode } from '../setup/types'

const overlap = (a: GNode, b: GNode) => a.x < b.x + NODE_W && b.x < a.x + NODE_W && a.y < b.y + NODE_H && b.y < a.y + NODE_H
const anyOverlap = (ns: GNode[]) => ns.some((a, i) => ns.slice(i + 1).some((b) => overlap(a, b)))
const mk = (id: string, kind: GNode['kind'], parent?: string): GNode => ({ id, kind, title: id, desc: 'd', parent, x: 0, y: 0, builtin: kind === 'tool' ? 'calculator' : undefined })

describe('tidy never overlaps', () => {
  it('sample', () => expect(anyOverlap(tidy(sampleGraph()))).toBe(false))
  it('every built-in architecture', () => { for (const p of PRESETS) expect(anyOverlap(tidy(p.graph())), p.id).toBe(false) })
  it('a big graph: 5 orchestrator items, 4 agents with 0 to 5 items each', () => {
    const g: GNode[] = [mk('user', 'user'), mk('orch', 'step')]
    for (let i = 0; i < 5; i++) g.push(mk(`o${i}`, i % 2 ? 'skill' : 'tool', 'orch'))
    for (let a = 0; a < 4; a++) {
      g.push(mk(`A${a}`, 'agent', 'orch'))
      for (let k = 0; k < a + 2 - (a === 3 ? 2 : 0) + (a === 1 ? 3 : 0); k++) g.push(mk(`A${a}k${k}`, 'mcp', `A${a}`))
    }
    const t = tidy(g)
    expect(t.length).toBe(g.length)
    expect(anyOverlap(t)).toBe(false)
  })
  it('freeSpot moves a new node off an occupied place', () => {
    const t = tidy(sampleGraph())
    const o = t.find((n) => n.id === 'orch')!
    const p = freeSpot(t, o.x, o.y)
    expect(overlap({ ...o, ...p, id: 'new' }, o)).toBe(false)
    expect(t.some((n) => overlap({ ...o, ...p, id: 'new' }, n))).toBe(false)
  })
})
