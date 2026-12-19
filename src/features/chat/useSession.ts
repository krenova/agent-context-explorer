import { useCallback, useRef, useState } from 'react'
import { runAgent, type McpPool, type TaskMemory } from '../../engine/agents/build'
import { prepareHistory } from '../../engine/agents/memory'
import type { CallRecord, Message } from '../../engine/providers'
import { specFromGraph } from '../../engine/setup/derive'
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

/** The live conversation: message history for the orchestrator and one Turn record per user message. */
export function useSession(settings: ConnectionSettings, graph: GNode[]) {
  const [turns, setTurns] = useState<Turn[]>([])
  const [pending, setPending] = useState<Pending | null>(null)
  const busy = pending !== null
  /** The full history. A memory strategy trims a copy of it for each turn, so nothing is lost for the next one. */
  const history = useRef<Message[]>([])
  const mcpPool = useRef<McpPool>(new Map())
  const taskMemory = useRef<TaskMemory>(new Map())
  const abort = useRef<AbortController | null>(null)

  const send = useCallback(async (text: string) => {
    if (!text.trim() || busy) return
    const spec = specFromGraph(graph)
    if (!spec) return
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
      const prep = await prepareHistory(history.current, spec.memory, { conn, model, settings: modelSettings, signal: abort.current.signal })
      if (prep.summaryCall) {
        prep.summaryCall.meta = { agentId: spec.id, agentName: spec.name, runId: `${spec.id}#memory`, historyLen: 0, purpose: 'memory_summary' }
        calls.push(prep.summaryCall)
      }
      if (prep.note) onEvent({ type: 'memory', agent: spec.name, note: prep.note })
      const historyLen = prep.messages.length
      const r = await runAgent(spec, {
        conn, model, settings: modelSettings, signal: abort.current.signal,
        mcpPool: mcpPool.current, taskMemory: taskMemory.current, onCall: (c) => calls.push(c), warnings, onEvent, runHookCode: runInSandbox,
      }, { history: prep.messages, userText: text, memoryNote: prep.note })
      // A failed turn is shown, but not added to the history the model sees.
      if (r.stoppedBy !== 'error') history.current = [...history.current, ...r.messages.slice(historyLen)]
      const error = r.stoppedBy === 'error' ? r.calls.at(-1)?.error?.message
        : r.stoppedBy === 'limit' ? `Stopped because ${r.limitReason ?? 'a limit was reached'}.` : undefined
      turn = {
        id: Date.now(), n: 0, user: text, output: r.output, stoppedBy: r.stoppedBy, calls,
        historyLen, durationMs: Math.round(performance.now() - t0), error, warnings,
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
  const reset = () => { history.current = []; taskMemory.current = new Map(); setTurns([]) }
  /** Replaces the conversation with one read from a session file. */
  const load = (t: Turn[], h: Message[]) => { history.current = h; taskMemory.current = new Map(); setTurns(t) }
  const snapshot = () => ({ turns, history: history.current })
  return { turns, busy, pending, send, stop, reset, load, snapshot }
}
