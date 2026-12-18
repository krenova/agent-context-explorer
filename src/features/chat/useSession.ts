import { useCallback, useRef, useState } from 'react'
import { runLoop } from '../../engine/loop'
import type { Message } from '../../engine/providers'
import { BUILTIN_TOOLS } from '../../engine/tools/registry'
import type { Turn } from '../../engine/tracing/model'
import { toModelSettings, type ConnectionSettings } from '../connections/useConnection'

/** The live conversation: message history for the model and one Turn record per user message. */
export function useSession(settings: ConnectionSettings) {
  const [turns, setTurns] = useState<Turn[]>([])
  const [busy, setBusy] = useState(false)
  const history = useRef<Message[]>([])
  const abort = useRef<AbortController | null>(null)

  const send = useCallback(async (text: string) => {
    if (!text.trim() || busy) return
    setBusy(true)
    abort.current = new AbortController()
    const t0 = performance.now()
    const historyLen = history.current.length
    try {
      const r = await runLoop({
        conn: { protocol: settings.protocol, baseUrl: settings.baseUrl, apiKey: settings.apiKey, headerStyle: settings.headerStyle, effortParam: settings.effortParam },
        model: settings.model,
        system: settings.instructions,
        history: history.current,
        userText: text,
        tools: Object.values(BUILTIN_TOOLS),
        settings: toModelSettings(settings),
        maxApiCalls: 8,
        signal: abort.current.signal,
      })
      // A failed turn is shown, but not added to the history the model sees.
      if (r.stoppedBy !== 'error') history.current = r.messages
      const error = r.stoppedBy === 'error' ? r.calls.at(-1)?.error?.message : r.stoppedBy === 'limit' ? 'Stopped at the limit of 8 API calls.' : undefined
      setTurns((ts) => [...ts, {
        id: Date.now(), n: ts.length + 1, user: text, output: r.output, stoppedBy: r.stoppedBy, calls: r.calls,
        historyLen, durationMs: Math.round(performance.now() - t0), error,
      }])
    } finally {
      setBusy(false)
    }
  }, [busy, settings])

  const stop = () => abort.current?.abort()
  const reset = () => { history.current = []; setTurns([]) }
  return { turns, busy, send, stop, reset }
}
