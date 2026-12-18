import { useState } from 'react'
import { buildComponents, rawViews, summarize } from '../../engine/inspection/components'
import type { Turn } from '../../engine/tracing/model'

const KIND_STYLE: Record<string, string> = {
  system: 'bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300',
  tools: 'bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300',
  history: 'bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300',
  user: 'bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300',
  tool: 'bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300',
  response: 'bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300',
  error: 'bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300',
}

function Row({ title, field, tokens, isNew, kind, open, onClick }: {
  title: string; field?: string; tokens?: number; isNew?: boolean; kind?: string; open: boolean; onClick: () => void
}) {
  return (
    <button onClick={onClick} aria-expanded={open}
      className={`flex w-full items-center gap-2 rounded-lg border px-3 py-2 text-left text-sm ${
        open ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/40' : 'border-zinc-200 hover:bg-zinc-50 dark:border-zinc-800 dark:hover:bg-zinc-800'}`}>
      <span className="text-zinc-400">{open ? '▾' : '▸'}</span>
      <span className="flex-1 font-medium">{title}</span>
      {field && <span className={`rounded px-1.5 py-0.5 font-mono text-[10px] ${KIND_STYLE[kind ?? 'tool']}`}>{field}</span>}
      {tokens != null && <span className="text-[11px] text-zinc-500">≈{tokens.toLocaleString()} tok</span>}
      {isNew && <span className="rounded bg-indigo-600 px-1.5 py-0.5 text-[10px] font-bold text-white">NEW</span>}
    </button>
  )
}

export function Inspector({ turn, width, onClose }: { turn: Turn; width: number; onClose: () => void }) {
  const [callIdx, setCallIdx] = useState(0)
  const [openIds, setOpenIds] = useState<Set<string>>(new Set())
  const toggle = (id: string) => setOpenIds((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n })
  const pick = (i: number) => { setCallIdx(i); setOpenIds(new Set()) }

  const call = turn.calls[callIdx]
  const prevSameRun = call ? turn.calls.slice(0, callIdx).reverse().find((c) => c.meta?.runId === call.meta?.runId) : undefined
  const comps = call ? buildComponents(call, prevSameRun, call.meta?.historyLen ?? turn.historyLen) : []
  const raw = call ? rawViews(call) : []

  return (
    <section className="card flex min-h-0 shrink-0 flex-col" style={{ width }}>
      <div className="flex items-center justify-between border-b border-zinc-100 px-4 py-3 dark:border-zinc-800">
        <div>
          <div className="label">Context inspector</div>
          <div className="text-sm font-semibold">Turn {turn.n} · {turn.calls.length} API call{turn.calls.length === 1 ? '' : 's'}</div>
        </div>
        <button className="btn-outline px-2 py-1" aria-label="Close inspector" onClick={onClose}>✕</button>
      </div>
      <div className="flex-1 space-y-4 overflow-y-auto p-4">
        <div className="space-y-2">
          <div className="label">API calls</div>
          {turn.calls.map((c, i) => (
            <button key={i} onClick={() => pick(i)}
              style={c.meta?.parentRunId ? { marginLeft: 16, width: 'calc(100% - 16px)' } : undefined}
              className={`w-full rounded-lg border px-3 py-2 text-left ${i === callIdx ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/40' : 'border-zinc-200 hover:bg-zinc-50 dark:border-zinc-800 dark:hover:bg-zinc-800'}`}>
              <div className="text-sm font-semibold">
                {c.meta?.parentRunId && <span className="mr-1 text-zinc-400">↳</span>}API call {i + 1}
                <span className="font-normal text-zinc-500"> · {c.meta ? `${c.meta.agentName}: ` : ''}{summarize(c)}</span>
              </div>
              <div className="text-[11px] text-zinc-500">
                {c.response ? `${c.response.usage.inputTokens.toLocaleString()} in · ${c.response.usage.outputTokens.toLocaleString()} out · ` : ''}
                {c.durationMs != null ? `${(c.durationMs / 1000).toFixed(1)} s` : 'no response'}
              </div>
            </button>
          ))}
        </div>

        {call && (
          <div className="space-y-2">
            <div className="label">What was sent and received in call {callIdx + 1}{call.meta ? ` · ${call.meta.agentName}` : ''}</div>
            {call.meta?.parentRunId && (
              <p className="text-xs text-zinc-500">
                A sub-agent call, started by the orchestrator's tool call <code>{call.meta.parentToolCallId}</code>. The orchestrator never sees this call, only the sub-agent's final answer.
              </p>
            )}
            {comps.map((c) => (
              <div key={c.id} className="space-y-2">
                <Row title={c.title} field={c.field} tokens={c.tokens} isNew={callIdx > 0 && c.isNew} kind={c.kind}
                  open={openIds.has(c.id)} onClick={() => toggle(c.id)} />
                {openIds.has(c.id) && <pre className="code">{c.content}</pre>}
              </div>
            ))}
            <div className="label pt-2">Raw</div>
            {raw.map((r) => (
              <div key={r.id} className="space-y-2">
                <Row title={r.title} open={openIds.has(r.id)} onClick={() => toggle(r.id)} />
                {openIds.has(r.id) && <pre className="code">{r.content}</pre>}
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  )
}
