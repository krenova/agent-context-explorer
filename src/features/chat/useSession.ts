import { useCallback, useRef, useState } from 'react'
import { runAgent, type McpPool } from '../../engine/agents/build'
import type { CallRecord, Message } from '../../engine/providers'
import { specFromGraph } from '../../engine/setup/derive'
import type { GNode } from '../../engine/setup/types'
import type { Turn } from '../../engine/tracing/model'
import { toModelSettings, type ConnectionSettings } from '../connections/useConnection'

/** The live conversation: message history for the orchestrator and one Turn record per user message. */
export function useSession(settings: ConnectionSettings, graph: GNode[]) {
  const [turns, setTurns] = useState<Turn[]>([])
  const [busy, setBusy] = useState(false)
  const history = useRef<Message[]>([])
  const mcpPool = useRef<McpPool>(new Map())
  const abort = useRef<AbortController | null>(null)

  const send = useCallback(async (text: string) => {
    if (!text.trim() || busy) return
    const spec = specFromGraph(graph)
    if (!spec) return
    setBusy(true)
    abort.current = new AbortController()
    const t0 = performance.now()
    const historyLen = history.current.length
    const calls: CallRecord[] = []
    const warnings: string[] = []
    try {
      const r = await runAgent(spec, {
        conn: { protocol: settings.protocol, baseUrl: settings.baseUrl, apiKey: settings.apiKey, headerStyle: settings.headerStyle, effortParam: settings.effortParam },
        model: settings.model, settings: toModelSettings(settings), signal: abort.current.signal,
        mcpPool: mcpPool.current, onCall: (c) => calls.push(c), warnings, maxApiCalls: 8,
      }, { history: history.current, userText: text })
      // A failed turn is shown, but not added to the history the model sees.
      if (r.stoppedBy !== 'error') history.current = r.messages
      const error = r.stoppedBy === 'error' ? r.calls.at(-1)?.error?.message : r.stoppedBy === 'limit' ? 'Stopped at the limit of 8 API calls.' : undefined
      setTurns((ts) => [...ts, {
        id: Date.now(), n: ts.length + 1, user: text, output: r.output, stoppedBy: r.stoppedBy, calls,
        historyLen, durationMs: Math.round(performance.now() - t0), error, warnings,
      }])
    } finally {
      setBusy(false)
    }
  }, [busy, settings, graph])

  const stop = () => abort.current?.abort()
  const reset = () => { history.current = []; setTurns([]) }
  return { turns, busy, send, stop, reset }
}
