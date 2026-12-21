import { describe, expect, it } from 'vitest'
import { runAgent, type RunContext } from '../agents/build'
import { evalRule, hookProblem, quarantineCode, readCodeResult, type HookInput } from '../agents/rules'
import type { CallRecord, Connection } from '../providers'
import { validate } from '../setup/derive'
import { specFromGraph } from './helpers'
import { sampleGraph } from '../setup/sample'
import type { GNode, HookEvent, HookRule } from '../setup/types'

const conn: Connection = { protocol: 'openai-chat', baseUrl: 'https://x/v1', apiKey: 'k' }
const toolCall = (id: string, name: string, args: object) => ({ choices: [{ finish_reason: 'tool_calls', message: { content: null, tool_calls: [{ id, type: 'function', function: { name, arguments: JSON.stringify(args) } }] } }], usage: { prompt_tokens: 1, completion_tokens: 1 } })
const say = (text: string) => ({ choices: [{ finish_reason: 'stop', message: { content: text } }], usage: { prompt_tokens: 1, completion_tokens: 1 } })

function setup(bodies: unknown[]) {
  const seen: any[] = []
  let n = 0
  const fetchImpl = (async (_u: string, init: RequestInit) => {
    seen.push(JSON.parse(init.body as string))
    return new Response(JSON.stringify(bodies[Math.min(n++, bodies.length - 1)]), { status: 200 })
  }) as unknown as typeof fetch
  const calls: CallRecord[] = []
  // In tests, code hooks run with plain new Function; the app runs them in a sandbox.
  const runHookCode = async (code: string, input: HookInput) => new Function('input', code)(input)
  const ctx: RunContext = { conn, model: 'm', fetchImpl, mcpPool: new Map(), taskMemory: new Map(), onCall: (r) => calls.push(r), warnings: [], runHookCode }
  return { seen, calls, ctx }
}

const inp = (text: string, event: HookEvent = 'output', tool?: string): HookInput => ({ event, agent: 'A', text, tool })
const rule = (check: HookRule['check'], value = '', extra: Partial<HookRule> = {}): HookRule => ({ check, value, ...extra })
const hook = (p: Partial<GNode>): GNode[] => [...sampleGraph(), { id: 'H1', kind: 'hook', title: 'Check', desc: '', parent: 'orch', x: 0, y: 0, onFail: 'block', ...p }]

describe('rules', () => {
  it('checks text, patterns, length and JSON the same way every time', () => {
    expect(evalRule(rule('contains', 'secret'), inp('A SECRET plan')).pass).toBe(false)
    expect(evalRule(rule('contains', 'secret', { caseSensitive: true }), inp('A SECRET plan')).pass).toBe(true)
    expect(evalRule(rule('missing', 'sources'), inp('no refs')).pass).toBe(false)
    expect(evalRule(rule('matches', '\\b\\d{16}\\b'), inp('card 1234567812345678')).pass).toBe(false)
    expect(evalRule(rule('no_match', '^\\{'), inp('{"a":1}')).pass).toBe(true)
    expect(evalRule(rule('longer_than', '5'), inp('123456')).reason).toMatch(/6 characters/)
    expect(evalRule(rule('not_json'), inp('```json\n{"a": 1}\n```')).pass).toBe(true)
    expect(evalRule(rule('not_json'), inp('nope')).pass).toBe(false)
    expect(evalRule(rule('tool_in', 'calculator, clock'), inp('{}', 'tool_call', 'Calculator')).pass).toBe(false)
  })
  it('adds text only where it can go', () => {
    expect(evalRule(rule('none', '', { inject: 'Be brief.' }), inp('hi', 'turn_start')).inject).toBe('Be brief.')
    expect(evalRule(rule('none', '', { inject: 'Be brief.' }), inp('hi', 'output')).inject).toBeUndefined()
  })
  it('reads what code returns', () => {
    expect(readCodeResult(undefined, 'output').pass).toBe(true)
    expect(readCodeResult(false, 'output').pass).toBe(false)
    expect(readCodeResult('too long', 'output')).toEqual({ pass: false, reason: 'too long' })
    expect(readCodeResult({ inject: 'x' }, 'tool_result')).toMatchObject({ pass: true, inject: 'x' })
  })
  it('reports hooks that cannot run', () => {
    expect(hookProblem({ hookType: 'rule', rule: rule('matches', '(') })).toMatch(/not a valid regular expression/)
    expect(hookProblem({ hookType: 'llm', hookEvent: 'turn_start', question: 'q' })).toMatch(/LLM judge/)
    expect(hookProblem({ hookType: 'code', code: ' ' })).toMatch(/no code/)
    expect(validate(hook({ hookType: 'rule', rule: rule('contains', '') }))).toContain('Check has no value for its rule.')
  })
  it('switches off code hooks that came from a file', () => {
    const { nodes, count } = quarantineCode(hook({ hookType: 'code', code: 'return true' }))
    expect(count).toBe(1)
    expect(nodes.find((n) => n.id === 'H1')!.disabled).toBe(true)
    expect(specFromGraph(nodes)!.hooks).toHaveLength(0)
  })
})

describe('deterministic hooks in a run', () => {
  it('a rule on the answer makes no API call', async () => {
    const { ctx, calls } = setup([say('My password is hunter2')])
    const r = await runAgent(specFromGraph(hook({ hookType: 'rule', hookEvent: 'output', rule: rule('contains', 'password') }))!, ctx, { history: [], userText: 'q' })
    expect(r.output).toBe('Blocked by hook "Check": It contains "password".')
    expect(calls).toHaveLength(1)
  })
  it('a message hook adds text to the message, or stops it before any API call', async () => {
    const a = setup([say('ok')])
    await runAgent(specFromGraph(hook({ hookType: 'rule', hookEvent: 'turn_start', rule: rule('contains', 'password', { inject: 'Answer in French.' }) }))!, a.ctx, { history: [], userText: 'hello' })
    expect(a.seen[0].messages.at(-1).content).toContain('Answer in French.')
    const b = setup([say('ok')])
    const r = await runAgent(specFromGraph(hook({ hookType: 'rule', hookEvent: 'turn_start', rule: rule('contains', 'password') }))!, b.ctx, { history: [], userText: 'my password' })
    expect(r.output).toMatch(/^Blocked by hook/)
    expect(b.seen).toHaveLength(0)
  })
  it('a tool-result hook can add to or withhold what the model sees', async () => {
    const a = setup([toolCall('c1', 'get_current_time', {}), say('4')])
    await runAgent(specFromGraph(hook({ hookType: 'code', hookEvent: 'tool_result', code: "return { inject: 'checked ' + input.tool }" }))!, a.ctx, { history: [], userText: 'q' })
    expect(a.seen[1].messages.find((m: any) => m.role === 'tool').content).toMatch(/\n\nchecked get_current_time$/)
    const b = setup([toolCall('c1', 'get_current_time', {}), say('hidden')])
    await runAgent(specFromGraph(hook({ hookType: 'rule', hookEvent: 'tool_result', rule: rule('matches', '.') }))!, b.ctx, { history: [], userText: 'q' })
    expect(b.seen[1].messages.find((m: any) => m.role === 'tool').content).toMatch(/withheld by hook "Check"/)
  })
  it('a code guard blocks a tool call; code that throws is skipped with a warning, or fails if asked', async () => {
    const a = setup([toolCall('c1', 'get_current_time', {}), say('blocked')])
    await runAgent(specFromGraph(hook({ hookType: 'code', hookEvent: 'tool_call', code: "if (input.tool === 'get_current_time') return 'no maths'" }))!, a.ctx, { history: [], userText: 'q' })
    expect(a.seen[1].messages.find((m: any) => m.role === 'tool').content).toMatch(/Blocked by hook "Check": no maths/)
    const b = setup([say('fine')])
    const r = await runAgent(specFromGraph(hook({ hookType: 'code', code: 'throw new Error("oops")' }))!, b.ctx, { history: [], userText: 'q' })
    expect(r.output).toBe('fine')
    expect(b.ctx.warnings[0]).toMatch(/failed: oops/)
    const c = setup([say('fine')])
    const r2 = await runAgent(specFromGraph(hook({ hookType: 'code', code: 'throw new Error("oops")', onError: 'fail' }))!, c.ctx, { history: [], userText: 'q' })
    expect(r2.output).toMatch(/The code failed: oops/)
  })
})

describe('write it for me', () => {
  it('accepts a rule only with a check from the menu', async () => {
    const { parseRuleReply, writeHook } = await import('../agents/hookWriter')
    expect(parseRuleReply('Here: {"title":"No cards","event":"output","check":"matches","value":"\\\\d{16}","caseSensitive":false,"inject":""}'))
      .toMatchObject({ title: 'No cards', event: 'output', rule: { check: 'matches', value: '\\d{16}' } })
    expect(() => parseRuleReply('{"check":"run_shell","value":"x"}')).toThrow(/does not exist/)
    const { ctx } = setup([say('TITLE: Short\nEVENT: output\n```javascript\nreturn input.text.length < 10\n```')])
    const w = await writeHook('code', 'keep it short', 'output', ctx)
    expect(w).toMatchObject({ title: 'Short', event: 'output', code: 'return input.text.length < 10' })
  })
})
