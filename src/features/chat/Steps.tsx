import { useEffect, useRef, useState } from 'react'
import type { Step } from '../../engine/tracing/live'

/** A small spinning ring, a tick or a cross, depending on how the step went. */
function StatusIcon({ status }: { status: Step['status'] }) {
  if (status === 'running') return <span className="mt-0.5 inline-block h-3.5 w-3.5 shrink-0 animate-spin rounded-full border-2 border-zinc-300 border-t-indigo-500 dark:border-zinc-700 dark:border-t-indigo-400" aria-label="running" />
  if (status === 'error') return <span className="mt-0.5 w-3.5 shrink-0 text-center text-xs font-bold text-red-600 dark:text-red-400" aria-label="failed">✕</span>
  return <span className="mt-0.5 w-3.5 shrink-0 text-center text-xs text-zinc-400" aria-label="done">✓</span>
}

const KIND_ICON: Record<Step['kind'], string> = { thinking: '✦', note: '›', tool: '⚙', delegate: '↗', hook: '⚖', memory: '≡', error: '!', flow: '→' }

const secs = (ms: number) => (ms < 1000 ? '<1 s' : `${Math.round(ms / 1000)} s`)

/** Thinking text: while it streams, show the newest lines in a short box that follows the text. */
function ThinkingText({ text, live }: { text: string; live: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => { if (live && ref.current) ref.current.scrollTop = ref.current.scrollHeight }, [text, live])
  if (!text.trim()) return <div className="text-xs italic text-zinc-400">{live ? 'The model is thinking. This provider does not show the thinking text.' : 'Thinking was not shown by the provider.'}</div>
  return (
    <div ref={ref} className={`whitespace-pre-wrap text-xs leading-relaxed text-zinc-500 ${live ? 'max-h-28 overflow-y-auto' : 'max-h-64 overflow-y-auto'}`}>{text}</div>
  )
}

function StepRow({ step, live }: { step: Step; live: boolean }) {
  const [open, setOpen] = useState(false)
  const running = step.status === 'running'
  const showBody = step.kind === 'thinking' ? (running && live) || open : open
  const hasBody = step.kind === 'thinking' || !!step.detail || !!step.result
  const took = step.endedAt ? step.endedAt - step.startedAt : 0
  return (
    <li className="relative" style={{ marginLeft: step.depth * 18 }}>
      <button type="button" disabled={!hasBody} onClick={() => setOpen((o) => !o)}
        className="flex w-full items-start gap-2 rounded-md px-1 py-0.5 text-left text-[13px] hover:bg-zinc-100 disabled:hover:bg-transparent dark:hover:bg-zinc-800/60">
        <StatusIcon status={step.status} />
        <span className="w-3 shrink-0 text-center text-zinc-400" aria-hidden>{KIND_ICON[step.kind]}</span>
        <span className={`min-w-0 flex-1 ${step.kind === 'note' ? 'italic text-zinc-600 dark:text-zinc-400' : 'text-zinc-700 dark:text-zinc-300'}`}>
          {step.kind === 'thinking' && step.depth > 0 ? `${step.agent} thinking` : step.title}
          {step.depth > 0 && step.kind !== 'thinking' && <span className="text-zinc-400"> · {step.agent}</span>}
          {!showBody && step.detail && step.kind !== 'thinking' && step.kind !== 'note' && (
            <span className="block truncate text-xs text-zinc-500">{step.detail}</span>
          )}
        </span>
        {took > 0 && <span className="shrink-0 text-[11px] text-zinc-400">{step.kind === 'thinking' ? `${secs(took)}` : secs(took)}</span>}
        {hasBody && <span className="shrink-0 text-[11px] text-zinc-400">{showBody ? '▾' : '▸'}</span>}
      </button>
      {showBody && (
        <div className="mb-1 ml-[38px] mt-0.5 space-y-1 border-l-2 border-zinc-200 pl-3 dark:border-zinc-700">
          {step.kind === 'thinking' ? <ThinkingText text={step.detail} live={running && live} /> : (
            <>
              {step.detail && <div className="whitespace-pre-wrap break-words text-xs text-zinc-500">{step.detail}</div>}
              {step.result && <div className="whitespace-pre-wrap break-words rounded bg-zinc-100 px-2 py-1 font-mono text-[11px] text-zinc-600 dark:bg-zinc-900 dark:text-zinc-400">{step.result}</div>}
            </>
          )}
        </div>
      )}
    </li>
  )
}

export function StepList({ steps, live }: { steps: Step[]; live: boolean }) {
  if (!steps.length) return null
  return <ol className="space-y-0.5">{steps.map((s) => <StepRow key={s.id} step={s} live={live} />)}</ol>
}

/** Seconds since `since`, updated every half second while mounted. */
export function useElapsed(since: number) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 500); return () => clearInterval(t) }, [])
  return Math.max(0, Math.floor((now - since) / 1000))
}

/** "Thought for 12 s · 4 steps" for a finished turn. Collapsed until clicked, like Claude and Gemini. */
export function DoneSteps({ steps, durationMs }: { steps: Step[]; durationMs: number }) {
  const [open, setOpen] = useState(false)
  if (!steps.length) return null
  const thinking = steps.filter((s) => s.kind === 'thinking').reduce((n, s) => n + ((s.endedAt ?? s.startedAt) - s.startedAt), 0)
  const actions = steps.filter((s) => s.kind !== 'thinking' && s.kind !== 'note').length
  const label = [
    thinking > 0 ? `Thought for ${secs(thinking)}` : `Worked for ${secs(durationMs)}`,
    actions ? `${actions} step${actions === 1 ? '' : 's'}` : '',
  ].filter(Boolean).join(' · ')
  return (
    <div className="max-w-[85%]">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open}
        className="flex items-center gap-1.5 rounded-md px-1 py-0.5 text-[13px] text-zinc-500 hover:bg-zinc-100 hover:text-zinc-800 dark:hover:bg-zinc-800 dark:hover:text-zinc-200">
        <span>{label}</span><span className="text-[11px]">{open ? '▾' : '▸'}</span>
      </button>
      {open && <div className="mt-1 rounded-xl border border-zinc-200 p-2 dark:border-zinc-800"><StepList steps={steps} live={false} /></div>}
    </div>
  )
}
