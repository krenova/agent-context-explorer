// "Write it for me": the model turns a plain description into a rule or into code for a hook.
// Nothing it writes runs until the user has seen it; a rule is checked against the menu's options.
import { callModel, type CallRecord, type Connection, type ModelSettings } from '../providers'
import type { HookEvent, HookRule } from '../setup/types'
import { CHECK_LABEL, CODE_HELP, EVENTS_FOR, EVENT_LABEL } from './rules'

export interface WrittenHook { title?: string; event?: HookEvent; rule?: HookRule; code?: string; call: CallRecord }

const CHECKS = Object.keys(CHECK_LABEL) as HookRule['check'][]
const EVENTS = EVENTS_FOR.rule

function ruleSystem() {
  return [
    'You configure a hook in an AI agent app. A hook is a deterministic check that runs at one moment:',
    ...EVENTS.map((e) => `- "${e}": ${EVENT_LABEL[e]}`),
    'The check says when the hook FAILS. Choose one:',
    ...CHECKS.map((c) => `- "${c}": ${CHECK_LABEL[c]}`),
    '"inject" is optional text added to the message (turn_start) or to the tool result (tool_result) when the check passes.',
    'For tool_call, the checked text is the tool arguments as JSON; for tool_result it is the tool output.',
    'Patterns are JavaScript regular expressions without slashes.',
    'Reply with only JSON: {"title": short name, "event": ..., "check": ..., "value": string, "caseSensitive": boolean, "inject": string}.',
  ].join('\n')
}

function codeSystem() {
  return [
    'You write a code hook for an AI agent app. Moments it can run:',
    ...EVENTS.map((e) => `- "${e}": ${EVENT_LABEL[e]}`),
    CODE_HELP,
    'Write plain modern JavaScript with no imports and no network calls. Keep it short and readable for students.',
    'Reply with a first line "TITLE: <short name>", a second line "EVENT: <moment>", then the function body in one ```javascript block.',
  ].join('\n')
}

const textOf = (c: CallRecord) => c.response?.parts.flatMap((p) => (p.type === 'text' ? [p.text] : [])).join('') ?? ''

export function parseRuleReply(text: string): { title?: string; event?: HookEvent; rule: HookRule } {
  const m = text.match(/\{[\s\S]*\}/)
  if (!m) throw new Error('The model did not reply with a rule.')
  let j: Record<string, unknown>
  try { j = JSON.parse(m[0]) } catch { throw new Error('The model replied with a rule that could not be read.') }
  const check = j.check as HookRule['check']
  if (!CHECKS.includes(check)) throw new Error(`The model chose a check that does not exist ("${String(j.check)}").`)
  const event = EVENTS.includes(j.event as HookEvent) ? (j.event as HookEvent) : undefined
  return {
    title: typeof j.title === 'string' ? j.title.slice(0, 60) : undefined, event,
    rule: { check, value: String(j.value ?? ''), caseSensitive: j.caseSensitive === true, inject: typeof j.inject === 'string' ? j.inject : '' },
  }
}

export function parseCodeReply(text: string): { title?: string; event?: HookEvent; code: string } {
  const block = text.match(/```(?:javascript|js)?\s*\n([\s\S]*?)```/)
  const code = (block ? block[1] : '').trim()
  if (!code) throw new Error('The model did not reply with code.')
  const title = text.match(/^TITLE:\s*(.+)$/m)?.[1].trim().slice(0, 60)
  const ev = text.match(/^EVENT:\s*([a-z_]+)/m)?.[1] as HookEvent | undefined
  return { title, event: ev && EVENTS.includes(ev) ? ev : undefined, code }
}

export async function writeHook(
  kind: 'rule' | 'code', description: string, event: HookEvent,
  ctx: { conn: Connection; model: string; settings?: ModelSettings; signal?: AbortSignal; fetchImpl?: typeof fetch },
): Promise<WrittenHook> {
  const call = await callModel(ctx.conn, {
    model: ctx.model, settings: ctx.settings, system: kind === 'rule' ? ruleSystem() : codeSystem(),
    messages: [{ role: 'user', parts: [{ type: 'text', text: `The hook should: ${description}\nPreferred moment, unless the description says otherwise: ${event}` }] }],
  }, { fetchImpl: ctx.fetchImpl, signal: ctx.signal })
  if (call.error) throw new Error(call.error.message)
  const text = textOf(call)
  return { ...(kind === 'rule' ? parseRuleReply(text) : parseCodeReply(text)), call }
}
