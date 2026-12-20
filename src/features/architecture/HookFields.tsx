import { useState } from 'react'
import { writeHook } from '../../engine/agents/hookWriter'
import {
  CAN_INJECT, CHECK_LABEL, CODE_HELP, CODE_TEMPLATES, EVENTS_FOR, EVENT_LABEL, evalRule, readCodeResult,
  type HookInput, type HookOutcome,
} from '../../engine/agents/rules'
import { DEFAULT_RULE, type GNode, type HookEvent, type HookRule, type HookType } from '../../engine/setup/types'
import { toModelSettings, type ConnectionSettings } from '../connections/useConnection'
import { runInSandbox } from '../hooks/sandbox'
import { Field } from './Field'
import { TIPS } from './tips'

const INTRO: Record<HookType, string> = {
  llm: 'A second model call answers one yes/no question. It costs an API call, and the same input can get a different verdict.',
  rule: 'A fixed check picked from a menu. No API call: the same input always gives the same result.',
  code: 'Your own JavaScript. No API call. It runs in a sealed sandbox with no network, no access to the page, and 1 second at most.',
}

const VALUE_HINT: Partial<Record<HookRule['check'], string>> = {
  contains: 'Text, e.g. password', missing: 'Text, e.g. Sources:', matches: 'Pattern, e.g. \\b\\d{16}\\b', no_match: 'Pattern, e.g. ^\\{',
  longer_than: 'Characters, e.g. 800', tool_in: 'Tool names, e.g. calculator, get_current_time',
}

const TEST_LABEL: Record<HookEvent, string> = {
  turn_start: 'A message to the agent', tool_call: 'Tool arguments (JSON)', tool_result: 'A tool result', output: 'An answer from the agent',
}

export function HookFields({ node, set, conn }: { node: GNode; set: (p: Partial<GNode>) => void; conn?: ConnectionSettings }) {
  const type: HookType = node.hookType ?? 'llm'
  const event: HookEvent = node.hookEvent ?? 'output'
  const rule: HookRule = { ...DEFAULT_RULE, ...node.rule }
  const setRule = (p: Partial<HookRule>) => set({ rule: { ...rule, ...p } })

  const changeType = (t: HookType) => {
    const ev = EVENTS_FOR[t].includes(event) ? event : 'output'
    set({ hookType: t, hookEvent: ev, ...(t === 'code' && !(node.code ?? '').trim() ? { code: CODE_TEMPLATES[ev] } : {}), ...(t === 'rule' && !node.rule ? { rule: DEFAULT_RULE } : {}) })
  }
  const changeEvent = (ev: HookEvent) => {
    // Swap in the matching example while the code is still an untouched example.
    const untouched = Object.values(CODE_TEMPLATES).includes((node.code ?? '').trim())
    set({ hookEvent: ev, ...(type === 'code' && untouched ? { code: CODE_TEMPLATES[ev] } : {}) })
  }

  return (
    <>
      {node.disabled && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
          This hook is switched off.{type === 'code' ? ' It came from a file: read the code before you switch it on.' : ''}
        </div>
      )}
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={!node.disabled} onChange={(e) => set({ disabled: !e.target.checked })} /> Hook is on
      </label>
      <Field label="Type" tip={TIPS.hookType}>
        <select className="field" value={type} onChange={(e) => changeType(e.target.value as HookType)}>
          <option value="llm">LLM judge</option>
          <option value="rule">Rule (deterministic)</option>
          <option value="code">JavaScript (deterministic)</option>
        </select>
      </Field>
      <p className="text-sm text-zinc-500">{INTRO[type]}</p>
      <Field label="When it runs" tip={TIPS.hookWhen}>
        <select className="field" value={event} onChange={(e) => changeEvent(e.target.value as HookEvent)}>
          {EVENTS_FOR[type].map((ev) => <option key={ev} value={ev}>{EVENT_LABEL[ev]}</option>)}
        </select>
      </Field>

      {type === 'llm' && (
        <>
          <Field label="Question the judge answers" tip={TIPS.hookQuestion} hint="Phrase it so that YES means it is fine.">
            <textarea className="field min-h-20" value={node.question ?? ''} onChange={(e) => set({ question: e.target.value })} />
          </Field>
          <Field label="Judge model" tip={TIPS.judgeModel} hint="Leave empty to use the same model as the agent.">
            <input className="field font-mono" value={node.judgeModel ?? ''} onChange={(e) => set({ judgeModel: e.target.value })} />
          </Field>
        </>
      )}

      {type === 'rule' && (
        <>
          <Field label="Check">
            <select className="field" value={rule.check} onChange={(e) => setRule({ check: e.target.value as HookRule['check'] })}>
              {(Object.keys(CHECK_LABEL) as HookRule['check'][])
                .filter((c) => c !== 'tool_in' || event === 'tool_call' || event === 'tool_result')
                .filter((c) => c !== 'none' || CAN_INJECT.includes(event))
                .map((c) => <option key={c} value={c}>{CHECK_LABEL[c]}</option>)}
            </select>
          </Field>
          {VALUE_HINT[rule.check] && (
            <Field label="Value">
              <input className="field font-mono" value={rule.value} placeholder={VALUE_HINT[rule.check]} onChange={(e) => setRule({ value: e.target.value })} />
            </Field>
          )}
          {['contains', 'missing', 'matches', 'no_match'].includes(rule.check) && (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={!!rule.caseSensitive} onChange={(e) => setRule({ caseSensitive: e.target.checked })} /> Match upper and lower case exactly
            </label>
          )}
          {CAN_INJECT.includes(event) && (
            <Field label={event === 'turn_start' ? 'Add to the message' : 'Add to the tool result'} tip={TIPS.hookInject} hint="Added when the check passes. The inspector shows it in the next API call. Leave empty to add nothing.">
              <textarea className="field min-h-16" value={rule.inject ?? ''} onChange={(e) => setRule({ inject: e.target.value })} />
            </Field>
          )}
        </>
      )}

      {type === 'code' && (
        <>
          <Field label="Code" tip={TIPS.hookCode} hint={CODE_HELP}>
            <textarea className="field min-h-48 font-mono text-xs" spellCheck={false} wrap="off" value={node.code ?? ''} onChange={(e) => set({ code: e.target.value })} />
          </Field>
          <Field label="If the code throws an error or takes too long" tip={TIPS.hookOnError}>
            <select className="field" value={node.onError ?? 'pass'} onChange={(e) => set({ onError: e.target.value as 'pass' | 'fail' })}>
              <option value="pass">Skip the hook and show a warning</option>
              <option value="fail">Count it as failed</option>
            </select>
          </Field>
        </>
      )}

      <Field label="If it fails" tip={TIPS.hookOnFail} hint={event === 'output'
        ? 'Retry sends the reason back to the agent (up to 2 times). Block replaces the answer. Warn only records it.'
        : event === 'turn_start' ? 'Retry and Block both stop the message before any API call. Warn only records it.'
        : event === 'tool_call' ? 'Retry and Block both stop the tool; the agent is told why. Warn only records it.'
        : 'Retry and Block both withhold the result; the agent is told why. Warn only records it.'}>
        <select className="field" value={node.onFail ?? 'retry'} onChange={(e) => set({ onFail: e.target.value as 'retry' | 'block' | 'warn' })}>
          <option value="retry">Retry with the reason</option>
          <option value="block">Block</option>
          <option value="warn">Warn only</option>
        </select>
      </Field>

      {type !== 'llm' && <WriteForMe node={node} kind={type} event={event} set={set} conn={conn} />}
      {type !== 'llm' && <TestBox node={node} kind={type} event={event} rule={rule} />}
    </>
  )
}

function WriteForMe({ node, kind, event, set, conn }: { node: GNode; kind: 'rule' | 'code'; event: HookEvent; set: (p: Partial<GNode>) => void; conn?: ConnectionSettings }) {
  const [text, setText] = useState('')
  const [state, setState] = useState<{ busy?: boolean; note?: string; error?: string }>({})
  const ready = !!conn?.apiKey && !!conn.model
  const go = async () => {
    if (!conn) return
    setState({ busy: true })
    try {
      const w = await writeHook(kind, text, event, {
        conn: { protocol: conn.protocol, baseUrl: conn.baseUrl, apiKey: conn.apiKey, headerStyle: conn.headerStyle, effortParam: conn.effortParam },
        model: conn.model, settings: toModelSettings(conn),
      })
      set({
        ...(w.title && /^(New hook|Output check|Hook)$/i.test(node.title) ? { title: w.title } : {}),
        ...(w.event ? { hookEvent: w.event } : {}),
        ...(w.rule ? { rule: w.rule } : {}), ...(w.code ? { code: w.code } : {}),
      })
      setState({ note: `Written by the model. Read it, then try it in the Test box before you rely on it.` })
    } catch (e) { setState({ error: (e as Error).message }) }
  }
  return (
    <div className="grid gap-2 rounded-lg border border-zinc-200 p-3 dark:border-zinc-800">
      <div className="label">Write it for me</div>
      <textarea className="field min-h-16" value={text} onChange={(e) => setText(e.target.value)}
        placeholder={kind === 'rule' ? 'e.g. Block any answer that mentions a credit card number' : 'e.g. Fail if the answer has more than three paragraphs'} aria-label="Describe the hook" />
      <button className="btn-outline w-fit" disabled={!ready || !text.trim() || state.busy} onClick={() => void go()}>
        {state.busy ? 'Writing…' : kind === 'rule' ? 'Fill in the rule' : 'Write the code'}
      </button>
      {!ready && <p className="text-xs text-zinc-500">Add an API key in Settings first. This makes one API call to your model.</p>}
      {state.note && <p className="text-xs text-emerald-700 dark:text-emerald-400">{state.note}</p>}
      {state.error && <p className="text-xs text-red-600 dark:text-red-400">{state.error}</p>}
    </div>
  )
}

function TestBox({ node, kind, event, rule }: { node: GNode; kind: 'rule' | 'code'; event: HookEvent; rule: HookRule }) {
  const toolEvent = event === 'tool_call' || event === 'tool_result'
  const [text, setText] = useState('')
  const [tool, setTool] = useState('calculator')
  const [out, setOut] = useState<{ busy?: boolean; result?: HookOutcome; error?: string }>({})
  const run = async () => {
    let args: Record<string, unknown> | undefined
    if (event === 'tool_call') { try { args = JSON.parse(text || '{}') } catch { setOut({ error: 'Tool arguments must be JSON, e.g. {"expression": "2+2"}' }); return } }
    const input: HookInput = { event, agent: 'Test', text, ...(toolEvent ? { tool } : {}), ...(args ? { args } : {}) }
    setOut({ busy: true })
    try {
      const result = kind === 'rule' ? evalRule(rule, input) : readCodeResult(await runInSandbox(node.code ?? '', input), event)
      setOut({ result })
    } catch (e) { setOut({ error: (e as Error).message }) }
  }
  return (
    <div className="grid gap-2 rounded-lg border border-zinc-200 p-3 dark:border-zinc-800">
      <div className="label">Test this hook</div>
      {toolEvent && <input className="field font-mono" value={tool} onChange={(e) => setTool(e.target.value)} aria-label="Tool name" placeholder="Tool name" />}
      <textarea className="field min-h-16 font-mono text-xs" value={text} onChange={(e) => setText(e.target.value)} aria-label={TEST_LABEL[event]} placeholder={TEST_LABEL[event]} />
      <button className="btn-outline w-fit" disabled={out.busy} onClick={() => void run()}>{out.busy ? 'Running…' : 'Test'}</button>
      {out.result && (
        <div role="status" className={`rounded-lg px-3 py-2 text-xs ${out.result.pass ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300' : 'bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300'}`}>
          <b>{out.result.pass ? 'Passes' : 'Fails'}</b>: {out.result.reason}
          {out.result.inject && <div className="mt-1">Adds: “{out.result.inject}”</div>}
        </div>
      )}
      {out.error && <p role="status" className="text-xs text-red-600 dark:text-red-400">Error: {out.error}</p>}
    </div>
  )
}
