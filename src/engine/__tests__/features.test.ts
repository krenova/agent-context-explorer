import { describe, expect, it } from 'vitest'
import { runAgent, type RunContext } from '../agents/build'
import { parseVerdict } from '../agents/hooks'
import { search } from '../agents/knowledge'
import { prepareHistory, splitTurns } from '../agents/memory'
import { buildComponents } from '../inspection/components'
import { runLoop, type LoopTool } from '../loop'
import type { CallRecord, Connection, Message } from '../providers'
import { specFromGraph } from '../setup/derive'
import { sampleGraph } from '../setup/sample'
import { DEFAULT_MEMORY, type GNode } from '../setup/types'

const conn: Connection = { protocol: 'openai-chat', baseUrl: 'https://x/v1', apiKey: 'k' }
const toolCall = (id: string, name: string, args: object, usage = { prompt_tokens: 10, completion_tokens: 5 }) => ({ choices: [{ finish_reason: 'tool_calls', message: { content: null, tool_calls: [{ id, type: 'function', function: { name, arguments: JSON.stringify(args) } }] } }], usage })
const say = (text: string, usage = { prompt_tokens: 10, completion_tokens: 5 }) => ({ choices: [{ finish_reason: 'stop', message: { content: text } }], usage })

function setup(bodies: unknown[]) {
  const seen: any[] = []
  let n = 0
  const fetchImpl = (async (_u: string, init: RequestInit) => {
    seen.push(JSON.parse(init.body as string))
    return new Response(JSON.stringify(bodies[Math.min(n++, bodies.length - 1)]), { status: 200 })
  }) as unknown as typeof fetch
  const calls: CallRecord[] = []
  const ctx: RunContext = { conn, model: 'm', fetchImpl, mcpPool: new Map(), taskMemory: new Map(), onCall: (r) => calls.push(r), warnings: [] }
  return { seen, calls, ctx }
}

const u = (t: string): Message => ({ role: 'user', parts: [{ type: 'text', text: t }] })
const a = (t: string): Message => ({ role: 'assistant', parts: [{ type: 'text', text: t }] })
const history: Message[] = [
  u('q1'), a('a1'),
  u('q2'), { role: 'assistant', parts: [{ type: 'tool_call', id: 'c', name: 'calculator', args: {} }] },
  { role: 'user', parts: [{ type: 'tool_result', callId: 'c', content: '5' }] }, a('a2'),
  u('q3'), a('a3'),
]

describe('memory', () => {
  it('splits into turns and never separates a tool call from its result', () => {
    const t = splitTurns(history)
    expect(t.map((x) => x.length)).toEqual([2, 4, 2])
  })
  it('all keeps everything; last_n keeps whole turns', async () => {
    expect((await prepareHistory(history, DEFAULT_MEMORY)).messages).toHaveLength(8)
    const p = await prepareHistory(history, { ...DEFAULT_MEMORY, strategy: 'last_n', turns: 2 })
    expect(p.messages).toHaveLength(6)
    expect(p.messages[0]).toEqual(u('q2'))
    expect(p.note).toMatch(/kept 6 of 8/)
    // the tool result is never first without its call
    const one = await prepareHistory(history, { ...DEFAULT_MEMORY, strategy: 'last_n', turns: 1 })
    expect(one.messages).toEqual([u('q3'), a('a3')])
  })
  it('token_budget drops the oldest turns but always keeps the newest', async () => {
    const p = await prepareHistory(history, { ...DEFAULT_MEMORY, strategy: 'token_budget', tokens: 1 })
    expect(p.messages).toEqual([u('q3'), a('a3')])
  })
  it('summarise replaces older turns with a summary produced by a model call', async () => {
    const { ctx, seen } = setup([say('They asked q1 and q2; the answer was 5.')])
    const p = await prepareHistory(history, { ...DEFAULT_MEMORY, strategy: 'summarise', turns: 1 }, ctx)
    expect(p.summaryCall).toBeTruthy()
    expect(p.messages[0].parts[0]).toMatchObject({ type: 'text', text: expect.stringContaining('Summary of the earlier conversation: They asked q1') })
    expect(p.messages.slice(-2)).toEqual([u('q3'), a('a3')])
    expect(seen[0].messages[1].content).toContain('q1')
  })
})

describe('limits and retries', () => {
  const tool: LoopTool = { name: 't', description: '', parameters: { type: 'object' }, async run() { return 'ok' } }
  it('stops at the tool call limit and says why', async () => {
    const { ctx } = setup([toolCall('c1', 't', {})])
    const r = await runLoop({ conn, model: 'm', history: [], userText: 'x', tools: [tool], limits: { maxToolCalls: 2 }, fetchImpl: ctx.fetchImpl })
    expect(r.stoppedBy).toBe('limit')
    expect(r.limitReason).toMatch(/tool call limit \(2\)/)
    expect(r.calls).toHaveLength(3)
  })
  it('stops at the token limit', async () => {
    const { ctx } = setup([toolCall('c1', 't', {}, { prompt_tokens: 600, completion_tokens: 500 })])
    const r = await runLoop({ conn, model: 'm', history: [], userText: 'x', tools: [tool], limits: { maxTokens: 1000 }, fetchImpl: ctx.fetchImpl })
    expect(r.limitReason).toMatch(/token limit/)
    expect(r.calls).toHaveLength(1)
  })
  it('switches a failing tool off after its retries are used', async () => {
    let runs = 0
    const bad: LoopTool = { ...tool, retries: 1, async run() { runs++; throw new Error('boom') } }
    const { ctx, seen } = setup([toolCall('c1', 't', {}), toolCall('c2', 't', {}), toolCall('c3', 't', {}), say('gave up')])
    const r = await runLoop({ conn, model: 'm', history: [], userText: 'x', tools: [bad], fetchImpl: ctx.fetchImpl })
    expect(r.output).toBe('gave up')
    expect(runs).toBe(2) // the first try and one retry; the third call is refused
    const results = seen[3].messages.filter((m: any) => m.role === 'tool').map((m: any) => m.content)
    expect(results[0]).toMatch(/Error: boom\. You may try again \(1 try left\)/)
    expect(results[1]).toMatch(/switched off/)
    expect(results[2]).toMatch(/failed too many times/)
  })
})

describe('knowledge bases', () => {
  const docs = [{ name: 'hr.md', text: 'Annual leave is 25 days per year.\n\nParental leave is 16 weeks for all staff.' }, { name: 'it.md', text: 'Laptops are replaced every four years.' }]
  it('ranks passages by BM25', () => {
    const r = search(docs, 'how many days of annual leave', 2)
    expect(r[0].source).toBe('hr.md')
    expect(r[0].text).toContain('25 days')
    expect(search(docs, 'zebra')).toEqual([])
  })
  const withKb = (mode: 'inject' | 'tool'): GNode[] => [...sampleGraph(), { id: 'K1', kind: 'kb', title: 'HR policy', desc: '', parent: 'orch', x: 0, y: 0, kbMode: mode, docs, topK: 2 }]
  it('inject mode adds passages to the first message as their own block', async () => {
    const { ctx, calls, seen } = setup([say('25 days')])
    await runAgent(specFromGraph(withKb('inject'))!, ctx, { history: [], userText: 'how many days of annual leave?' })
    const content = seen[0].messages.at(-1).content as string
    expect(content).toContain('<knowledge name="hr_policy">')
    const comps = buildComponents(calls[0], undefined, 0)
    expect(comps.map((c) => c.kind)).toEqual(['system', 'tools', 'user', 'knowledge', 'response'].filter((k) => k !== 'tools' || comps.some((c) => c.kind === 'tools')))
    expect(comps.find((c) => c.kind === 'user')!.content).toBe('how many days of annual leave?')
    expect(comps.find((c) => c.kind === 'knowledge')!.title).toBe('Knowledge injected: hr_policy')
  })
  it('tool mode gives the agent a search tool', async () => {
    const { ctx, seen } = setup([toolCall('s1', 'search_hr_policy', { query: 'parental leave' }), say('16 weeks')])
    await runAgent(specFromGraph(withKb('tool'))!, ctx, { history: [], userText: 'parental leave?' })
    expect(seen[0].tools.map((t: any) => t.function.name)).toContain('search_hr_policy')
    expect(seen[1].messages.find((m: any) => m.role === 'tool').content).toContain('16 weeks')
  })
})

describe('hooks (LLM judge)', () => {
  it('reads verdicts', () => {
    expect(parseVerdict('{"pass": false, "reason": "no numbers"}')).toEqual({ pass: false, reason: 'no numbers' })
    expect(parseVerdict('Sure! {"pass":true,"reason":"ok"} done')).toEqual({ pass: true, reason: 'ok' })
    expect(parseVerdict('No, it is missing the units.')!.pass).toBe(false)
    expect(parseVerdict('hmm')).toBeNull()
  })
  const hookGraph = (onFail: 'retry' | 'block' | 'warn', event: 'output' | 'tool_call' = 'output'): GNode[] =>
    [...sampleGraph(), { id: 'H1', kind: 'hook', title: 'Has numbers', desc: '', parent: 'orch', x: 0, y: 0, hookEvent: event, question: 'Does the answer contain a number?', onFail }]
  const verdict = (pass: boolean, reason = '') => say(JSON.stringify({ pass, reason }))

  it('retry: a failed check sends the reason back and the agent answers again', async () => {
    const { ctx, calls, seen } = setup([say('It is big.'), verdict(false, 'no number given'), say('It is 42.'), verdict(true, 'has a number')])
    const r = await runAgent(specFromGraph(hookGraph('retry'))!, ctx, { history: [], userText: 'how big?' })
    expect(r.output).toBe('It is 42.')
    expect(calls.map((c) => c.meta!.purpose ?? 'agent')).toEqual(['agent', 'hook_judge', 'agent', 'hook_judge'])
    expect(calls[1].meta).toMatchObject({ hookId: 'H1', parentRunId: calls[0].meta!.runId })
    expect(seen[2].messages.at(-1).content).toContain('A reviewer rejected your answer: no number given')
    expect(buildComponents(calls[2], calls[0], calls[2].meta!.historyLen).find((c) => c.kind === 'user')!.title).toBe('Validation retry: Has numbers')
  })
  it('block: the answer is replaced and a warning is recorded', async () => {
    const { ctx } = setup([say('It is big.'), verdict(false, 'no number given')])
    const r = await runAgent(specFromGraph(hookGraph('block'))!, ctx, { history: [], userText: 'how big?' })
    expect(r.output).toBe('Blocked by hook "Has numbers": no number given')
    expect(ctx.warnings[0]).toMatch(/stopped Orchestrator's answer/)
  })
  it('warn: the answer goes through with a warning', async () => {
    const { ctx } = setup([say('It is big.'), verdict(false, 'no number given')])
    const r = await runAgent(specFromGraph(hookGraph('warn'))!, ctx, { history: [], userText: 'how big?' })
    expect(r.output).toBe('It is big.')
    expect(ctx.warnings[0]).toMatch(/flagged/)
  })
  it('gives up after the retry limit', async () => {
    const { ctx } = setup([say('x'), verdict(false, 'bad'), say('y'), verdict(false, 'bad'), say('z'), verdict(false, 'bad')])
    const r = await runAgent(specFromGraph(hookGraph('retry'))!, ctx, { history: [], userText: 'q' })
    expect(r.output).toMatch(/^Blocked by hook/)
  })
  it('tool_call hook: a failed check blocks the tool before it runs', async () => {
    const { ctx, seen } = setup([toolCall('c1', 'get_current_time', {}), verdict(false, 'not allowed'), say('I could not check the time.')])
    const r = await runAgent(specFromGraph(hookGraph('block', 'tool_call'))!, ctx, { history: [], userText: 'time?' })
    expect(r.output).toBe('I could not check the time.')
    const toolMsg = seen[2].messages.find((m: any) => m.role === 'tool').content
    expect(toolMsg).toMatch(/Blocked by hook "Has numbers": not allowed/)
  })
  it('an unreadable or failed judge lets the answer through', async () => {
    const { ctx } = setup([say('fine'), say('hmm')])
    const r = await runAgent(specFromGraph(hookGraph('block'))!, ctx, { history: [], userText: 'q' })
    expect(r.output).toBe('fine')
  })
})

describe('sub-agent memory between tasks', () => {
  it('fresh by default; remember_last carries earlier tasks into the next one', async () => {
    const g = sampleGraph().map((n) => (n.id === 'A2' ? { ...n, memory: { ...DEFAULT_MEMORY, betweenTasks: 'remember_last' as const, rememberTasks: 2 } } : n))
    const { ctx, seen } = setup([
      toolCall('d1', 'maths_agent', { task: 'first task' }), say('one'), say('done 1'),
      toolCall('d2', 'maths_agent', { task: 'second task' }), say('two'), say('done 2'),
    ])
    const spec = specFromGraph(g)!
    await runAgent(spec, ctx, { history: [], userText: 'a' })
    await runAgent(spec, ctx, { history: [], userText: 'b' })
    const second = seen[4].messages.filter((m: any) => m.role !== 'system')
    expect(second.map((m: any) => m.content)).toEqual(['first task', 'one', 'second task'])
    // memory note appears in the inspector for the second task's run
    expect(ctx.taskMemory.get('A2')).toHaveLength(2)
  })
  it('a sub-agent that hits a limit reports why to its parent', async () => {
    const g = sampleGraph().map((n) => (n.id === 'A2' ? { ...n, limits: { maxApiCalls: 1, maxToolCalls: 0, maxTokens: 0 } } : n))
    const { ctx, seen } = setup([toolCall('d1', 'maths_agent', { task: 't' }), toolCall('c1', 'calculator', { expression: '1+1' }), say('sorry')])
    await runAgent(specFromGraph(g)!, ctx, { history: [], userText: 'x' })
    expect(seen[2].messages.find((m: any) => m.role === 'tool').content).toMatch(/Maths agent stopped because the API call limit \(1\) was reached/)
  })
})
