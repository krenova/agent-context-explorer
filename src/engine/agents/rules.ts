// Deterministic hooks: fixed rules picked from a menu, and the user's own JavaScript.
// Neither makes an API call, so the same input always gives the same result.
import type { GNode, HookEvent, HookRule, HookSpec, HookType } from '../setup/types'

/** What a hook is given. `text` is the thing being checked: the message, the tool input, the tool result or the answer. */
export interface HookInput {
  event: HookEvent
  agent: string
  text: string
  tool?: string
  args?: Record<string, unknown>
}

export interface HookOutcome {
  pass: boolean
  reason: string
  /** Text to add to the message or the tool result (turn_start and tool_result only). */
  inject?: string
}

export const EVENT_LABEL: Record<HookEvent, string> = {
  turn_start: 'When the agent gets a message or task',
  tool_call: 'Before each tool call (guard)',
  tool_result: 'After each tool result',
  output: "On the agent's final answer (validator)",
}

export const EVENTS_FOR: Record<HookType, HookEvent[]> = {
  llm: ['output', 'tool_call'],
  rule: ['turn_start', 'tool_call', 'tool_result', 'output'],
  code: ['turn_start', 'tool_call', 'tool_result', 'output'],
}

/** Events whose hooks can add text. */
export const CAN_INJECT: HookEvent[] = ['turn_start', 'tool_result']

export const CHECK_LABEL: Record<HookRule['check'], string> = {
  contains: 'Fail when it contains the text',
  missing: 'Fail when it does not contain the text',
  matches: 'Fail when it matches the pattern (regular expression)',
  no_match: 'Fail when it does not match the pattern',
  longer_than: 'Fail when it is longer than (characters)',
  not_json: 'Fail when it is not valid JSON',
  tool_in: 'Fail when the tool is one of (comma-separated names)',
  none: 'Never fail (only add text)',
}

const needsValue = (c: HookRule['check']) => !['not_json', 'none'].includes(c)

function regex(rule: HookRule): RegExp {
  return new RegExp(rule.value, rule.caseSensitive ? '' : 'i')
}

/** Runs a rule. Pure and synchronous. */
export function evalRule(rule: HookRule, input: HookInput): HookOutcome {
  const text = input.text
  const cs = !!rule.caseSensitive
  const has = (needle: string) => (cs ? text.includes(needle) : text.toLowerCase().includes(needle.toLowerCase()))
  const fail = (reason: string): HookOutcome => ({ pass: false, reason })
  const pass = (reason: string): HookOutcome => {
    const inject = CAN_INJECT.includes(input.event) && rule.inject?.trim() ? rule.inject : undefined
    return { pass: true, reason, ...(inject ? { inject } : {}) }
  }
  switch (rule.check) {
    case 'contains': return rule.value && has(rule.value) ? fail(`It contains "${rule.value}".`) : pass(`It does not contain "${rule.value}".`)
    case 'missing': return rule.value && !has(rule.value) ? fail(`It does not contain "${rule.value}".`) : pass(`It contains "${rule.value}".`)
    case 'matches': return regex(rule).test(text) ? fail(`It matches /${rule.value}/.`) : pass(`It does not match /${rule.value}/.`)
    case 'no_match': return regex(rule).test(text) ? pass(`It matches /${rule.value}/.`) : fail(`It does not match /${rule.value}/.`)
    case 'longer_than': {
      const max = Number(rule.value)
      return text.length > max ? fail(`It is ${text.length} characters, over the limit of ${max}.`) : pass(`${text.length} of ${max} characters.`)
    }
    case 'not_json': {
      try { JSON.parse(text.trim().replace(/^```(?:json)?\s*|\s*```$/g, '')); return pass('It is valid JSON.') } catch { return fail('It is not valid JSON.') }
    }
    case 'tool_in': {
      if (!input.tool) return pass('Not a tool call.')
      const names = rule.value.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean)
      return names.includes(input.tool.toLowerCase()) ? fail(`The tool "${input.tool}" is not allowed.`) : pass(`"${input.tool}" is allowed.`)
    }
    case 'none': return pass('No check.')
  }
}

/** Turns whatever the user's code returned into an outcome. Nothing, true, or {pass: true} passes. */
export function readCodeResult(v: unknown, event: HookEvent): HookOutcome {
  if (v === undefined || v === null || v === true) return { pass: true, reason: 'The code passed it.' }
  if (v === false) return { pass: false, reason: 'The code failed it.' }
  if (typeof v === 'string') return { pass: false, reason: v }
  if (typeof v === 'object') {
    const o = v as { pass?: unknown; reason?: unknown; inject?: unknown }
    const passed = o.pass !== false
    const inject = passed && CAN_INJECT.includes(event) && typeof o.inject === 'string' && o.inject.trim() ? o.inject : undefined
    return { pass: passed, reason: typeof o.reason === 'string' ? o.reason : passed ? 'The code passed it.' : 'The code failed it.', ...(inject ? { inject } : {}) }
  }
  return { pass: true, reason: `The code returned ${typeof v}; treated as a pass.` }
}

export const CODE_HELP =
  'Write the body of a function. It receives `input` with: event, agent, text (what is being checked), and for tool events tool and args. ' +
  'Return nothing or true to pass; return false, a reason string, or { pass: false, reason } to fail; return { inject: "text" } to add text ' +
  '(only when the agent gets a message, or after a tool result). The code runs in a sealed sandbox: no network, no page, no storage, 1 second at most.'

export const CODE_TEMPLATES: Record<HookEvent, string> = {
  turn_start: `// Runs when the agent gets a message. input.text is the message.
if (/password|api key/i.test(input.text)) {
  return { pass: false, reason: 'Do not share secrets with the agent.' }
}
return { inject: 'Today is ' + new Date().toDateString() + '.' }`,
  tool_call: `// Runs before each tool call. input.tool is the tool name, input.args its arguments.
if (input.tool === 'calculator' && String(input.args?.expression ?? '').length > 100) {
  return { pass: false, reason: 'That expression is too long.' }
}
return true`,
  tool_result: `// Runs after each tool result. input.text is the result the model is about to see.
if (input.text.length > 2000) {
  return { pass: false, reason: 'The tool result is too long.' }
}
return { inject: '(Checked by a code hook.)' }`,
  output: `// Runs on the final answer. input.text is the answer.
const words = input.text.trim().split(/\\s+/).length
if (words > 200) return { pass: false, reason: 'Keep the answer under 200 words (it has ' + words + ').' }
return true`,
}

/** Why a hook cannot run as configured, or null. Phrased to follow the hook's name. */
export function hookProblem(n: Pick<GNode, 'hookType' | 'question' | 'rule' | 'code' | 'hookEvent'>): string | null {
  const type = n.hookType ?? 'llm'
  const event = n.hookEvent ?? 'output'
  if (!EVENTS_FOR[type].includes(event)) return 'cannot run at that moment as an LLM judge.'
  if (type === 'llm') return (n.question ?? '').trim() ? null : 'has no question for the judge.'
  if (type === 'code') return (n.code ?? '').trim() ? null : 'has no code.'
  const r = n.rule
  if (!r) return 'has no rule.'
  if (needsValue(r.check) && !r.value.trim()) return 'has no value for its rule.'
  if (r.check === 'longer_than' && !(Number(r.value) > 0)) return 'needs a number of characters.'
  if (r.check === 'none' && !(r.inject ?? '').trim()) return 'neither checks nor adds anything.'
  if (r.check === 'matches' || r.check === 'no_match') {
    try { regex(r) } catch { return 'has a pattern that is not a valid regular expression.' }
  }
  return null
}

export const hookReady = (h: HookSpec) =>
  !hookProblem({ hookType: h.type, question: h.question, rule: h.rule, code: h.code, hookEvent: h.event })

/** The text a hook checks for a tool call: the arguments as JSON. */
export const toolCallText = (args: Record<string, unknown>) => JSON.stringify(args)

/** Code hooks that came from a file are switched off until the user has read them. Returns how many. */
export function quarantineCode(nodes: GNode[]): { nodes: GNode[]; count: number } {
  let count = 0
  const out = nodes.map((n) => {
    if (n.kind !== 'hook' || n.hookType !== 'code' || !(n.code ?? '').trim() || n.disabled) return n
    count++
    return { ...n, disabled: true }
  })
  return { nodes: out, count }
}
