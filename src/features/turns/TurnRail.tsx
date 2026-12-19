import type { Turn } from '../../engine/tracing/model'

interface Props {
  turns: Turn[]
  selected: number | null
  inspectorOpen: boolean
  /** Without a width the turns show as a row of chips that scrolls sideways (phones and tablets). */
  width?: number
  onSelect: (id: number) => void
  /** Starts a new session; the current one stays in the list. */
  onReset: () => void
}

export function TurnRail({ turns, selected, inspectorOpen, width, onSelect, onReset }: Props) {
  const tokens = (t: Turn) => t.calls.reduce((n, c) => n + (c.response ? c.response.usage.inputTokens + c.response.usage.outputTokens : 0), 0)
  if (!width) return (
    <div className="flex shrink-0 items-center gap-2" aria-label="Turns">
      <div className="flex min-w-0 flex-1 gap-2 overflow-x-auto pb-1">
        {turns.length === 0 && <span className="py-1.5 text-xs text-zinc-500">No turns yet. Each message you send becomes a turn you can inspect.</span>}
        {turns.map((t) => {
          const on = selected === t.id && inspectorOpen
          return (
            <button key={t.id} onClick={() => onSelect(t.id)} aria-pressed={on}
              className={`shrink-0 rounded-full border px-3 py-1.5 text-left text-xs ${
                on ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/40' : 'border-zinc-200 bg-white hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900 dark:hover:bg-zinc-800'}`}>
              <span className="font-semibold">Turn {t.n}</span>{t.stoppedBy === 'error' && <span className="ml-1 text-red-600">!</span>}
              <span className="text-zinc-500"> · {t.calls.length} call{t.calls.length === 1 ? '' : 's'}</span>
            </button>
          )
        })}
      </div>
      <button className="btn-outline shrink-0 px-2.5 py-1.5 text-xs" disabled={!turns.length} onClick={onReset}
        title="Start a new session with the same architecture. This one stays in the session list.">New</button>
    </div>
  )
  return (
    <aside className="card flex shrink-0 flex-col gap-2 overflow-hidden p-3" style={{ width }}>
      <div className="label">Turns</div>
      <div className="flex-1 space-y-2 overflow-y-auto">
        {turns.length === 0 && <p className="text-xs text-zinc-500">No turns yet.</p>}
        {turns.map((t) => {
          const on = selected === t.id && inspectorOpen
          return (
            <button key={t.id} onClick={() => onSelect(t.id)}
              className={`w-full rounded-lg border px-3 py-2 text-left text-sm ${
                on ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/40' : 'border-zinc-200 hover:bg-zinc-50 dark:border-zinc-800 dark:hover:bg-zinc-800'}`}>
              <div className="font-semibold">Turn {t.n}{t.stoppedBy === 'error' && <span className="ml-1 text-red-600">!</span>}</div>
              <div className="text-[11px] text-zinc-500">{t.calls.length} call{t.calls.length === 1 ? '' : 's'} · {tokens(t).toLocaleString()} tok</div>
            </button>
          )
        })}
      </div>
      <button className="btn-outline" disabled={!turns.length} onClick={onReset}
        title="Start a new session with the same architecture. This one stays in the session list.">New conversation</button>
    </aside>
  )
}
