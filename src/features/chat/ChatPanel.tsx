import { useEffect, useRef, useState } from 'react'
import { liveStatus } from '../../engine/tracing/live'
import type { Turn } from '../../engine/tracing/model'
import { Markdown } from '../../shared/markdown/Markdown'
import { DoneSteps, StepList, useElapsed } from './Steps'
import type { Pending } from './useSession'

interface Props {
  turns: Turn[]
  busy: boolean
  pending: Pending | null
  onStop: () => void
  selected: number | null
  ready: boolean
  onSend: (text: string) => void
  onSelect: (id: number) => void
  placeholder?: string
}

export function ChatPanel({ turns, busy, pending, onStop, selected, ready, onSend, onSelect, placeholder }: Props) {
  const [text, setText] = useState('')
  const end = useRef<HTMLDivElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  // Follow new content, unless the user has scrolled up to read something.
  const stick = useRef(true)
  useEffect(() => { if (stick.current) end.current?.scrollIntoView({ block: 'end' }) }, [turns.length, busy, pending])

  const submit = () => {
    if (!text.trim() || busy || !ready) return
    onSend(text); setText('')
  }

  return (
    <section className="card flex min-h-0 min-w-0 flex-1 flex-col md:min-w-72">
      <div ref={scroller} className="flex-1 space-y-4 overflow-y-auto p-3 sm:p-5"
        onScroll={(e) => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60 }}>
        {turns.length === 0 && !pending && (
          <p className="text-sm text-zinc-500">
            {ready
              ? 'Say something. Try: "What is (17.5 * 4) - 2^5, and what time is it?" Then click a turn on the right to see what was sent to the model.'
              : 'Open Settings (the gear at the top right) and add a provider and API key first.'}
          </p>
        )}
        {turns.map((t) => (
          <div key={t.id} className="space-y-2">
            <div className="flex justify-end">
              <div className="max-w-[90%] sm:max-w-[80%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-zinc-900 px-4 py-2 text-sm text-white dark:bg-zinc-100 dark:text-zinc-900">{t.user}</div>
            </div>
            {t.steps && t.steps.length > 0 && <DoneSteps steps={t.steps} durationMs={t.durationMs} />}
            <div className="flex">
              {/* A div, not a button: the answer can contain links, diagrams and text to copy. */}
              <div onClick={(e) => { if (!window.getSelection()?.toString() && !(e.target as HTMLElement).closest('a,button')) onSelect(t.id) }}
                className={`max-w-full sm:max-w-[85%] ${/```mermaid|\n\|.*\|/.test(t.output) ? 'w-full sm:w-[85%]' : ''} cursor-pointer rounded-2xl rounded-bl-md border px-4 py-2 text-left text-sm ${
                  selected === t.id ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/40' : 'border-zinc-200 bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900'}`}>
                {t.output ? <Markdown text={t.output} /> : <span className="text-zinc-500">(no text answer)</span>}
                {t.error && <div className="mt-1 text-xs text-red-600 dark:text-red-400">{t.error}</div>}
                {t.warnings.map((w) => <div key={w} className="mt-1 text-xs text-amber-700 dark:text-amber-400">{w}</div>)}
                <button type="button" onClick={() => onSelect(t.id)} className="mt-1 text-[11px] text-zinc-500 hover:underline">
                  {t.calls.length} API call{t.calls.length === 1 ? '' : 's'} · {(t.durationMs / 1000).toFixed(1)} s · {selected === t.id ? 'inspecting' : 'click to inspect'}
                </button>
              </div>
            </div>
          </div>
        ))}
        {pending && <Live pending={pending} onStop={onStop} />}
        <div ref={end} />
      </div>
      <div className="flex gap-2 border-t border-zinc-100 p-3 dark:border-zinc-800">
        <textarea className="field min-h-10 resize-none" rows={1} placeholder={placeholder ?? "Message the orchestrator"} value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit() } }} />
        <button className="btn shrink-0" disabled={busy || !ready || !text.trim()} onClick={submit}>Send</button>
      </div>
    </section>
  )
}

/** The turn in progress: the user's message, a status line with a timer, the steps so far and the answer as it is written. */
function Live({ pending, onStop }: { pending: Pending; onStop: () => void }) {
  const elapsed = useElapsed(pending.startedAt)
  const { live } = pending
  return (
    <div className="space-y-2" aria-live="polite">
      <div className="flex justify-end">
        <div className="max-w-[90%] sm:max-w-[80%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-zinc-900 px-4 py-2 text-sm text-white dark:bg-zinc-100 dark:text-zinc-900">{pending.user}</div>
      </div>
      <div className="max-w-full sm:max-w-[85%] space-y-2">
        <div className="flex items-center gap-2 text-[13px]">
          <span className="relative flex h-2.5 w-2.5"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-indigo-400 opacity-60" /><span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-indigo-500" /></span>
          <span className="ace-shimmer font-medium">{liveStatus(live)}</span>
          <span className="text-zinc-400">{elapsed} s</span>
          <button type="button" className="ml-auto rounded-md px-2 py-0.5 text-xs text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800" onClick={onStop}>Stop</button>
        </div>
        {live.steps.length > 0 && <div className="rounded-xl border border-zinc-200 p-2 dark:border-zinc-800"><StepList steps={live.steps} live /></div>}
        {live.draft && (
          <div className={`${/```mermaid/.test(live.draft) ? 'w-full' : ''} rounded-2xl rounded-bl-md border border-zinc-200 bg-zinc-50 px-4 py-2 text-sm dark:border-zinc-800 dark:bg-zinc-900`}>
            <Markdown text={live.draft} streaming /><span className="ml-0.5 inline-block h-4 w-1.5 translate-y-0.5 animate-pulse bg-zinc-400" />
          </div>
        )}
      </div>
    </div>
  )
}
