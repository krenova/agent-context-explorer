import { useCallback, useRef, useState } from 'react'
import type { McpPool, TaskMemory } from '../../engine/agents/build'
import type { CallRecord, Message } from '../../engine/providers'
import { workflowFromGraph } from '../../engine/setup/derive'
import { runWorkflow } from '../../engine/agents/workflow'
import type { GNode } from '../../engine/setup/types'
import { applyLive, emptyLive, type LiveEvent, type LiveState } from '../../engine/tracing/live'
import type { Turn } from '../../engine/tracing/model'
import { runInSandbox } from '../hooks/sandbox'
import { toModelSettings, type ConnectionSettings } from '../connections/useConnection'

/** The turn being worked on: the user's message and the live steps, until the turn is finished. */
export interface Pending {
  user: string
  startedAt: number
  live: LiveState
}

/** The live conversation: one Turn record per user message, the conversation itself, and each agent node's own memory. */
export function useSession(settings: ConnectionSettings, graph: GNode[]) {
  const [turns, setTurns] = useState<Turn[]>([])
  const [pending, setPending] = useState<Pending | null>(null)
  const busy = pending !== null
  /** The conversation: your messages and the final answers. */
  const history = useRef<Message[]>([])
  /** Each agent node's full history, by node id. Its memory setting trims a copy for each run, so nothing is lost. */
  const memories = useRef<Record<string, Message[]>>({})
  const mcpPool = useRef<McpPool>(new Map())
  const taskMemory = useRef<TaskMemory>(new Map())
  const abort = useRef<AbortController | null>(null)

  const send = useCallback(async (text: string) => {
    if (!text.trim() || busy) return
    const wf = workflowFromGraph(graph)
    if (!wf) return
    abort.current = new AbortController()
    const t0 = performance.now()
    const startedAt = Date.now()
    const calls: CallRecord[] = []
    const warnings: string[] = []
    // Events can arrive many times a second while streaming; draw at most once per frame.
    let live = emptyLive()
    let frame = 0
    const draw = () => { frame = 0; setPending({ user: text, startedAt, live }) }
    const showThinking = settings.showThinking
    const onEvent = (e: LiveEvent) => {
      if (!showThinking && e.type === 'delta' && e.delta.kind === 'thinking') return
      live = applyLive(live, e); if (!frame) frame = requestAnimationFrame(draw) }
    setPending({ user: text, startedAt, live })

    const conn = { protocol: settings.protocol, baseUrl: settings.baseUrl, apiKey: settings.apiKey, headerStyle: settings.headerStyle, effortParam: settings.effortParam, stream: settings.stream }
    const model = settings.model
    const modelSettings = toModelSettings(settings)
    let turn: Turn
    try {
      // The app walks the arrows from Start to End. Each agent node remembers its own earlier exchanges.
      const first = wf.nodes[wf.nodes[wf.startId].node.next?.[0]?.to ?? '']?.node
      const historyLen = first ? (memories.current[first.id]?.length ?? 0) : 0
      const r = await runWorkflow(wf, {
        conn, model, settings: modelSettings, signal: abort.current.signal,
        mcpPool: mcpPool.current, taskMemory: taskMemory.current, onCall: (c) => calls.push(c), warnings, onEvent, runHookCode: runInSandbox,
      }, { userText: text, memories: memories.current })
      // A failed turn is shown, but not added to what the agents remember.
      if (r.stoppedBy === 'done') { history.current = [...history.current, ...r.messages]; memories.current = r.memories }
      turn = {
        id: Date.now(), n: 0, user: text, output: r.stoppedBy === 'done' ? r.output : '', stoppedBy: r.stoppedBy, calls,
        historyLen, durationMs: Math.round(performance.now() - t0), warnings,
        error: r.stoppedBy === 'done' ? undefined : r.stoppedBy === 'limit' ? `Stopped because ${r.limitReason ?? 'a limit was reached'}.` : (r.limitReason ?? 'The run failed.'),
      }
    } catch (e) {
      const stopped = (e as Error).name === 'AbortError'
      turn = {
        id: Date.now(), n: 0, user: text, output: '', stoppedBy: 'error', calls, historyLen: history.current.length,
        durationMs: Math.round(performance.now() - t0), error: stopped ? 'Stopped.' : (e as Error).message, warnings,
      }
    } finally {
      if (frame) cancelAnimationFrame(frame)
    }
    const now = Date.now()
    turn.steps = live.steps.map((s) => (s.status === 'running' ? { ...s, status: 'done' as const, endedAt: now } : s))
    setTurns((ts) => [...ts, { ...turn, n: ts.length + 1 }])
    setPending(null)
  }, [busy, settings, graph])

  const stop = () => abort.current?.abort()
  const reset = () => { history.current = []; memories.current = {}; taskMemory.current = new Map(); setTurns([]) }
  /** Replaces the conversation with one read from a session file. */
  const load = (t: Turn[], h: Message[], m: Record<string, Message[]> = {}) => { history.current = h; memories.current = m; taskMemory.current = new Map(); setTurns(t) }
  const snapshot = () => ({ turns, history: history.current, memories: memories.current })
  return { turns, busy, pending, send, stop, reset, load, snapshot }
}
