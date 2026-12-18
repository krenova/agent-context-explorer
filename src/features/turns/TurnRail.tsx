import type { Turn } from '../../engine/tracing/model'

interface Props {
  turns: Turn[]
  selected: number | null
  inspectorOpen: boolean
  width: number
  onSelect: (id: number) => void
  onReset: () => void
}

export function TurnRail({ turns, selected, inspectorOpen, width, onSelect, onReset }: Props) {
  const tokens = (t: Turn) => t.calls.reduce((n, c) => n + (c.response ? c.response.usage.inputTokens + c.response.usage.outputTokens : 0), 0)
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
      <button className="btn-outline" disabled={!turns.length} onClick={onReset}>New conversation</button>
    </aside>
  )
}
