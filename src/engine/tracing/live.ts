// What the user sees while a turn runs: a list of steps (thinking, tool calls, sub-agents, hooks)
// built from events the engine sends as they happen. Kept with the turn afterwards, like Claude's
// or Gemini's "show thinking" panel.
import type { CallMeta, StreamDelta } from '../providers'
import type { HookEvent, HookType } from '../setup/types'

const HOOK_ON: Record<HookEvent, string> = { turn_start: 'Checking the message', tool_call: 'Checking a tool call', tool_result: 'Checking a tool result', output: 'Checking the answer' }

export type ToolKind = 'builtin' | 'mcp' | 'skill' | 'kb' | 'delegate'

export type LiveEvent =
  | { type: 'call_start'; callId: string; meta?: Omit<CallMeta, 'historyLen'> }
  | { type: 'delta'; callId: string; delta: StreamDelta }
  | { type: 'call_end'; callId: string; ok: boolean; toolCalls: number; error?: string }
  | { type: 'tool_start'; runId: string; toolCallId: string; name: string; label?: string; kind?: ToolKind; args: Record<string, unknown> }
  | { type: 'tool_end'; runId: string; toolCallId: string; ok: boolean; result: string }
  | { type: 'hook_start'; runId: string; hookId: string; name: string; on: HookEvent; hookType?: HookType }
  | { type: 'hook_end'; runId: string; hookId: string; pass: boolean; reason: string; onFail: string; inject?: string; hookType?: HookType }
  | { type: 'memory'; agent: string; note: string }
  | { type: 'flow_start'; runId: string; nodeId: string; name: string; kind: 'step' | 'router' | 'fork' | 'join'; n: number }
  | { type: 'flow_end'; runId: string; ok: boolean; result: string }

const FLOW_TITLE = { step: 'Agent node', router: 'Router', fork: 'Parallel', join: 'Join' } as const

export type StepKind = 'thinking' | 'note' | 'tool' | 'delegate' | 'hook' | 'memory' | 'error' | 'flow'

export interface Step {
  id: string
  kind: StepKind
  /** The agent this step belongs to. */
  agent: string
  /** 0 for a flow node, 1 for its agent's own steps, 2 for its sub-agents, and so on. */
  depth: number
  title: string
  /** Thinking text, tool arguments, the task given to a sub-agent, or the hook's verdict. */
  detail: string
  result?: string
  status: 'running' | 'done' | 'error'
  startedAt: number
  endedAt?: number
}

export interface LiveState {
  steps: Step[]
  /** The answer as it is being written: the text of the agent node that is running now. */
  draft: string
  /** Runs of agent nodes (their text is the draft), as opposed to sub-agents and judges. */
  top: Record<string, true>
  depthOf: Record<string, number>
  agentOf: Record<string, string>
  /** callId → runId, and the run's purpose. */
  callRun: Record<string, { runId: string; purpose?: string }>
}

export const emptyLive = (): LiveState => ({ steps: [], draft: '', top: {}, depthOf: {}, agentOf: {}, callRun: {} })

const short = (v: unknown, n = 400) => { const s = typeof v === 'string' ? v : JSON.stringify(v); return s.length > n ? `${s.slice(0, n)}…` : s }

function toolTitle(e: Extract<LiveEvent, { type: 'tool_start' }>): string {
  const label = e.label ?? e.name
  switch (e.kind) {
    case 'delegate': return `Asked ${label}`
    case 'skill': return `Loaded skill: ${String(e.args.name ?? '')}`
    case 'kb': return `Searched ${label}`
    case 'mcp': return `Used ${label}`
    default: return `Used ${label}`
  }
}

function toolDetail(e: Extract<LiveEvent, { type: 'tool_start' }>): string {
  if (e.kind === 'delegate') return String(e.args.task ?? '')
  if (e.kind === 'kb') return String(e.args.query ?? short(e.args))
  if (e.kind === 'skill') return ''
  return short(e.args)
}

/** Applies one event. Returns a new state object (steps are copied only where they change). */
export function applyLive(s: LiveState, e: LiveEvent, now = Date.now()): LiveState {
  const steps = [...s.steps]
  const close = (i: number, status: Step['status'] = 'done') => { if (i >= 0 && steps[i].status === 'running') steps[i] = { ...steps[i], status, endedAt: now } }
  const lastIdx = (pred: (x: Step) => boolean) => { for (let i = steps.length - 1; i >= 0; i--) if (pred(steps[i])) return i; return -1 }
  const add = (st: Omit<Step, 'startedAt' | 'status'> & { status?: Step['status'] }) => steps.push({ status: 'running', startedAt: now, ...st })

  switch (e.type) {
    case 'call_start': {
      const runId = e.meta?.runId ?? e.callId
      const depth = e.meta?.parentRunId ? (s.depthOf[e.meta.parentRunId] ?? 0) + 1 : (s.depthOf[runId] ?? 0)
      // An agent node's own run: started by the flow, not by another agent's tool call.
      const isTop = !e.meta?.parentRunId || e.meta.parentRunId.startsWith('flow:')
      return {
        ...s, steps, top: isTop ? { ...s.top, [runId]: true } : s.top,
        depthOf: { ...s.depthOf, [runId]: depth },
        agentOf: { ...s.agentOf, [runId]: e.meta?.agentName ?? 'Agent' },
        callRun: { ...s.callRun, [e.callId]: { runId, purpose: e.meta?.purpose } },
      }
    }
    case 'delta': {
      const run = s.callRun[e.callId]
      if (!run || run.purpose) return s
      const depth = s.depthOf[run.runId] ?? 0
      const agent = s.agentOf[run.runId] ?? 'Agent'
      const id = `${e.callId}:thinking`
      const i = steps.findIndex((x) => x.id === id)
      if (e.delta.kind === 'thinking') {
        if (i < 0) add({ id, kind: 'thinking', agent, depth, title: 'Thinking', detail: e.delta.text })
        else steps[i] = { ...steps[i], detail: steps[i].detail + e.delta.text }
        return { ...s, steps }
      }
      close(i)
      if (e.delta.kind === 'text' && s.top[run.runId]) return { ...s, steps, draft: s.draft + e.delta.text }
      return { ...s, steps }
    }
    case 'call_end': {
      const run = s.callRun[e.callId]
      close(steps.findIndex((x) => x.id === `${e.callId}:thinking`))
      if (!e.ok) {
        add({ id: `${e.callId}:error`, kind: 'error', agent: run ? s.agentOf[run.runId] ?? '' : '', depth: run ? s.depthOf[run.runId] ?? 0 : 0, title: 'API call failed', detail: e.error ?? '', status: 'error' })
        return { ...s, steps }
      }
      // Text written before a tool call is a remark on the way, not the answer: keep it as a step.
      if (run && !run.purpose && s.top[run.runId] && e.toolCalls > 0 && s.draft.trim()) {
        add({ id: `${e.callId}:note`, kind: 'note', agent: s.agentOf[run.runId] ?? '', depth: s.depthOf[run.runId] ?? 0, title: s.draft.trim(), detail: '', status: 'done' })
        return { ...s, steps, draft: '' }
      }
      return { ...s, steps }
    }
    case 'tool_start': {
      add({
        id: `tool:${e.runId}:${e.toolCallId}`, kind: e.kind === 'delegate' ? 'delegate' : 'tool',
        agent: s.agentOf[e.runId] ?? '', depth: s.depthOf[e.runId] ?? 0, title: toolTitle(e), detail: toolDetail(e),
      })
      return { ...s, steps }
    }
    case 'tool_end': {
      const i = steps.findIndex((x) => x.id === `tool:${e.runId}:${e.toolCallId}`)
      if (i >= 0) steps[i] = { ...steps[i], result: short(e.result, 600), status: e.ok ? 'done' : 'error', endedAt: now }
      return { ...s, steps }
    }
    case 'hook_start': {
      add({
        id: `hook:${e.runId}:${e.hookId}:${steps.length}`, kind: 'hook', agent: s.agentOf[e.runId] ?? '', depth: s.depthOf[e.runId] ?? 0,
        title: `Checked by hook: ${e.name}`, detail: `${HOOK_ON[e.on]}${e.hookType && e.hookType !== 'llm' ? ` (${e.hookType === 'rule' ? 'rule' : 'code'}, no API call)` : ''}`,
      })
      return { ...s, steps }
    }
    case 'hook_end': {
      const i = lastIdx((x) => x.kind === 'hook' && x.id.startsWith(`hook:${e.runId}:${e.hookId}:`) && x.status === 'running')
      if (i >= 0) {
        const verdict = e.pass ? 'Passed' : `Failed (${e.onFail})`
        const how = e.hookType && e.hookType !== 'llm' ? ` [${e.hookType === 'rule' ? 'rule' : 'code'}, no API call]` : ''
        const added = e.inject ? ` Added: "${short(e.inject, 200)}"` : ''
        steps[i] = { ...steps[i], detail: `${e.reason ? `${verdict}: ${e.reason}` : verdict}${added}${how}`, status: e.pass || e.onFail === 'warn' ? 'done' : 'error', endedAt: now }
      }
      // A rejected answer is rewritten, so the draft starts again.
      return { ...s, steps, draft: !e.pass && e.onFail === 'retry' && s.top[e.runId] ? '' : s.draft }
    }
    case 'flow_start': {
      // A workflow step or router. Its own calls and tools appear nested under it.
      add({ id: `flow:${e.nodeId}:${e.runId}`, kind: 'flow', agent: e.name, depth: 0, title: `${e.kind === 'fork' || e.kind === 'join' ? '' : `${e.n} · `}${FLOW_TITLE[e.kind]}: ${e.name}`, detail: '' })
      return { ...s, steps, draft: '', depthOf: { ...s.depthOf, [e.runId]: 0 }, agentOf: { ...s.agentOf, [e.runId]: e.name } }
    }
    case 'flow_end': {
      const i = lastIdx((x) => x.kind === 'flow' && x.id.endsWith(`:${e.runId}`))
      if (i >= 0) steps[i] = { ...steps[i], result: short(e.result, 800), status: e.ok ? 'done' : 'error', endedAt: now }
      return { ...s, steps }
    }
    case 'memory': {
      add({ id: `memory:${steps.length}`, kind: 'memory', agent: e.agent, depth: 0, title: 'Trimmed the conversation history', detail: e.note, status: 'done' })
      return { ...s, steps }
    }
  }
}

/** One short line for the header while the turn runs, e.g. "Asking Maths agent…". */
export function liveStatus(s: LiveState): string {
  const running = [...s.steps].reverse().find((x) => x.status === 'running')
  if (running) {
    if (running.kind === 'thinking') return running.depth ? `${running.agent} is thinking…` : 'Thinking…'
    if (running.kind === 'delegate') return `${running.title.replace(/^Asked/, 'Asking')}…`
    if (running.kind === 'flow') return `${running.title.replace(/^\d+ · /, '')}…`
    if (running.kind === 'hook') return `${running.title.replace(/^Checked/, 'Being checked')}…`
    return `${running.title.replace(/^Used/, 'Using').replace(/^Searched/, 'Searching').replace(/^Loaded/, 'Loading')}…`
  }
  if (s.draft) return 'Writing the answer…'
  return 'Working…'
}

/** The workflow nodes a turn went through, in order, read from its steps (Start and End are added by the caller). */
export function flowPathOf(steps: Step[] = []): string[] {
  return steps.filter((s) => s.kind === 'flow').map((s) => s.id.split(':')[1])
}
