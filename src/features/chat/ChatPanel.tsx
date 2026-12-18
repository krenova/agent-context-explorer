import { useEffect, useRef, useState } from 'react'
import type { Turn } from '../../engine/tracing/model'

interface Props {
  turns: Turn[]
  busy: boolean
  selected: number | null
  ready: boolean
  onSend: (text: string) => void
  onSelect: (id: number) => void
}

export function ChatPanel({ turns, busy, selected, ready, onSend, onSelect }: Props) {
  const [text, setText] = useState('')
  const end = useRef<HTMLDivElement>(null)
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }) }, [turns.length, busy])

  const submit = () => {
    if (!text.trim() || busy || !ready) return
    onSend(text); setText('')
  }

  return (
    <section className="card flex min-h-0 min-w-72 flex-1 flex-col">
      <div className="flex-1 space-y-4 overflow-y-auto p-5">
        {turns.length === 0 && (
          <p className="text-sm text-zinc-500">
            {ready
              ? 'Say something. Try: "What is (17.5 * 4) - 2^5, and what time is it?" Then click a turn on the right to see what was sent to the model.'
              : 'Set up a provider and key on the Connection tab first.'}
          </p>
        )}
        {turns.map((t) => (
          <div key={t.id} className="space-y-2">
            <div className="flex justify-end">
              <div className="max-w-[80%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-zinc-900 px-4 py-2 text-sm text-white dark:bg-zinc-100 dark:text-zinc-900">{t.user}</div>
            </div>
            <div className="flex">
              <button onClick={() => onSelect(t.id)}
                className={`max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-bl-md border px-4 py-2 text-left text-sm ${
                  selected === t.id ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/40' : 'border-zinc-200 bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900'}`}>
                {t.output || <span className="text-zinc-500">(no text answer)</span>}
                {t.error && <div className="mt-1 text-xs text-red-600 dark:text-red-400">{t.error}</div>}
                {t.warnings.map((w) => <div key={w} className="mt-1 text-xs text-amber-700 dark:text-amber-400">{w}</div>)}
                <div className="mt-1 text-[11px] text-zinc-500">{t.calls.length} API call{t.calls.length === 1 ? '' : 's'} · {(t.durationMs / 1000).toFixed(1)} s · click to inspect</div>
              </button>
            </div>
          </div>
        ))}
        {busy && <p className="text-sm text-zinc-500">Thinking…</p>}
        <div ref={end} />
      </div>
      <div className="flex gap-2 border-t border-zinc-100 p-3 dark:border-zinc-800">
        <textarea className="field min-h-10 resize-none" rows={1} placeholder="Message the orchestrator" value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit() } }} />
        <button className="btn shrink-0" disabled={busy || !ready || !text.trim()} onClick={submit}>Send</button>
      </div>
    </section>
  )
}
