import { useState } from 'react'
import { buildComponents, rawViews, summarize } from '../../engine/inspection/components'
import type { Turn } from '../../engine/tracing/model'
import type { CallRecord } from '../../engine/providers'
import { PartDot, type PartId } from '../../shared/parts'

/** A sub-agent's call (nested under the agent node that delegated), as opposed to an agent node's own call. */
const isSub = (c: CallRecord) => !!c.meta?.parentRunId && !c.meta.parentRunId.startsWith('flow:')

// Which part colour each kind of component gets (a small dot, see STYLE.md).
const KIND_PART: Record<string, PartId> = { system: 'system', tools: 'tools', memory: 'memory', history: 'memory', user: 'user', knowledge: 'knowledge', tool: 'tools', response: 'response' }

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
      {kind && KIND_PART[kind] && <PartDot part={KIND_PART[kind]} />}
      <span className="flex-1 font-medium">{title}</span>
      {field && <span className={`rounded px-1.5 py-0.5 font-mono text-[10px] ${KIND_STYLE[kind ?? 'tool']}`}>{field}</span>}
      {tokens != null && <span className="text-[11px] text-zinc-500">≈{tokens.toLocaleString()} tok</span>}
      {isNew && <span className="rounded bg-indigo-600 px-1.5 py-0.5 text-[10px] font-bold text-white">NEW</span>}
    </button>
  )
}

const GROUPS: [string, string][] = [
  ['system', 'System prompt'], ['tools', 'Tool definitions'], ['memory', 'Memory'], ['history', 'Earlier messages'], ['knowledge', 'Knowledge'],
  ['user', 'User / task messages'], ['tool', 'Tool results'], ['response', 'Model responses'], ['error', 'Errors'],
]

function ByPart({ turn, openIds, toggle }: { turn: Turn; openIds: Set<string>; toggle: (id: string) => void }) {
  const per = turn.calls.map((call, i) => {
    const prev = turn.calls.slice(0, i).reverse().find((c) => c.meta?.runId === call.meta?.runId)
    return { i, call, comps: buildComponents(call, prev, call.meta?.historyLen ?? turn.historyLen) }
  })
  return (
    <div className="space-y-4">
      <p className="text-xs text-zinc-500">The same parts as above, but gathered across all {turn.calls.length} API calls so you can see how each part grows or repeats.</p>
      {GROUPS.map(([kind, label]) => {
        const rows = per.flatMap((p) => p.comps.filter((c) => c.kind === kind).map((c) => ({ ...p, c })))
        if (!rows.length) return null
        return (
          <div key={kind} className="space-y-2">
            <div className="label">{label} · {rows.length}</div>
            {rows.map(({ i, call, c }) => {
              const id = `part-${i}-${c.id}`
              return (
                <div key={id} className="space-y-2">
                  <Row title={`Call ${i + 1}${call.meta ? ` · ${call.meta.agentName}` : ''} · ${c.title}`} field={c.field} tokens={c.tokens} isNew={i > 0 && c.isNew} kind={c.kind}
                    open={openIds.has(id)} onClick={() => toggle(id)} />
                  {openIds.has(id) && <pre className="code">{c.content}</pre>}
                </div>
              )
            })}
          </div>
        )
      })}
    </div>
  )
}

/** `width` sets a fixed width beside the chat; without it the inspector fills its container (a drawer on smaller screens). */
export function Inspector({ turn, width, onClose }: { turn: Turn; width?: number; onClose: () => void }) {
  const [callIdx, setCallIdx] = useState(0)
  const [view, setView] = useState<'call' | 'part'>('call')
  const [openIds, setOpenIds] = useState<Set<string>>(new Set())
  const toggle = (id: string) => setOpenIds((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n })
  const pick = (i: number) => { setCallIdx(i); setOpenIds(new Set()) }

  const call = turn.calls[callIdx]
  const prevSameRun = call ? turn.calls.slice(0, callIdx).reverse().find((c) => c.meta?.runId === call.meta?.runId) : undefined
  const comps = call ? buildComponents(call, prevSameRun, call.meta?.historyLen ?? turn.historyLen) : []
  const raw = call ? rawViews(call) : []

  return (
    <section className={`card flex min-h-0 shrink-0 flex-col ${width ? '' : 'h-full w-full rounded-none sm:rounded-2xl'}`} style={width ? { width } : undefined}>
      <div className="flex items-center justify-between border-b border-zinc-100 px-4 py-3 dark:border-zinc-800">
        <div>
          <div className="label">Context inspector</div>
          <div className="text-sm font-semibold">Turn {turn.n} · {turn.calls.length} API call{turn.calls.length === 1 ? '' : 's'}</div>
        </div>
        <button className="btn-outline px-2 py-1" aria-label="Close inspector" onClick={onClose}>✕</button>
      </div>
      <div className="flex-1 space-y-4 overflow-y-auto p-4">
        <div className="flex rounded-xl bg-zinc-100 p-1 dark:bg-zinc-800" role="tablist" aria-label="Inspector view">
          {([['call', 'By API call'], ['part', 'Grouped by part']] as const).map(([id, label]) => (
            <button key={id} role="tab" aria-selected={view === id} onClick={() => setView(id)}
              className={`flex-1 rounded-lg px-3 py-1 text-sm font-semibold ${view === id ? 'bg-white shadow-sm dark:bg-zinc-950' : 'text-zinc-600 dark:text-zinc-400'}`}>{label}</button>
          ))}
        </div>
        {turn.warnings.length > 0 && (
          <ul className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200">
            {turn.warnings.map((w, i) => <li key={i}>{w}</li>)}
          </ul>
        )}
        {view === 'part' && <ByPart turn={turn} openIds={openIds} toggle={toggle} />}
        <div className="space-y-2" hidden={view !== 'call'}>
          <div className="label">API calls</div>
          {turn.calls.map((c, i) => (
            <button key={i} onClick={() => pick(i)}
              style={isSub(c) ? { marginLeft: 16, width: 'calc(100% - 16px)' } : undefined}
              className={`w-full rounded-lg border px-3 py-2 text-left ${i === callIdx ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/40' : 'border-zinc-200 hover:bg-zinc-50 dark:border-zinc-800 dark:hover:bg-zinc-800'}`}>
              <div className="text-sm font-semibold">
                {isSub(c) && <span className="mr-1 text-zinc-400">↳</span>}API call {i + 1}
                {c.meta?.purpose === 'hook_judge' && <span className="ml-2 rounded bg-zinc-200 px-1.5 py-0.5 text-[10px] font-bold uppercase dark:bg-zinc-700">hook</span>}
                {c.meta?.purpose === 'memory_summary' && <span className="ml-2 rounded bg-zinc-200 px-1.5 py-0.5 text-[10px] font-bold uppercase dark:bg-zinc-700">memory</span>}
                {c.meta?.purpose === 'route' && <span className="ml-2 rounded bg-zinc-200 px-1.5 py-0.5 text-[10px] font-bold uppercase dark:bg-zinc-700">router</span>}
                <span className="font-normal text-zinc-500"> · {c.meta ? `${c.meta.agentName}: ` : ''}{summarize(c)}</span>
              </div>
              <div className="text-[11px] text-zinc-500">
                {c.response ? `${c.response.usage.inputTokens.toLocaleString()} in · ${c.response.usage.outputTokens.toLocaleString()} out · ` : ''}
                {c.durationMs != null ? `${(c.durationMs / 1000).toFixed(1)} s` : 'no response'}
              </div>
            </button>
          ))}
        </div>

        {call && view === 'call' && (
          <div className="space-y-2">
            <div className="label">What was sent and received in call {callIdx + 1}{call.meta ? ` · ${call.meta.agentName}` : ''}</div>
            {call.meta?.parentToolCallId === 'step' ? (
              <p className="text-xs text-zinc-500">
                An agent node further along the flow. Its message is what the flow gave it: the previous node's text, the whole flow so far, or its template. It does not know which nodes ran before it.
              </p>
            ) : isSub(call) && call.meta && (
              <p className="text-xs text-zinc-500">
                A sub-agent call, started by its agent node's tool call <code>{call.meta.parentToolCallId}</code>. The agent node never sees this call, only the sub-agent's final answer.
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
