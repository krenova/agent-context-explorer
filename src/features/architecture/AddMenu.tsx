import { useEffect, useMemo, useRef, useState } from 'react'
import { FLOW_KINDS, HOST_KINDS, isWorkflow, type NodeKind } from '../../engine/setup/types'
import { PartDot, type PartId } from '../../shared/parts'
import type { Architecture } from './useArchitecture'

interface Part { kind: NodeKind; name: string; desc: string; part?: PartId }

/** The parts, grouped by the job they do. The group names double as vocabulary for the lesson. */
const GROUPS: { label: string; flowOnly?: boolean; parts: Part[] }[] = [
  {
    label: 'Flow', flowOnly: true, parts: [
      { kind: 'step', name: 'Agent node', desc: 'An agent; its output goes to the next node' },
      { kind: 'router', name: 'Router', desc: 'One small call picks the next node' },
      { kind: 'fork', name: 'Parallel', desc: 'Runs branches at the same time' },
      { kind: 'join', name: 'Join', desc: 'Waits for branches and combines them' },
      { kind: 'end', name: 'End', desc: 'Whatever reaches it is the answer' },
    ],
  },
  { label: 'Delegate', parts: [{ kind: 'agent', name: 'Sub-agent', desc: 'A helper with a fresh context', part: 'agents' }] },
  {
    label: 'Abilities', parts: [
      { kind: 'tool', name: 'Tool', desc: 'The model asks, the app runs', part: 'tools' },
      { kind: 'mcp', name: 'MCP server', desc: 'Tools from a server on the web', part: 'mcp' },
      { kind: 'skill', name: 'Skill', desc: 'Instructions loaded only when needed', part: 'skills' },
    ],
  },
  {
    label: 'Context and checks', parts: [
      { kind: 'kb', name: 'Knowledge base', desc: 'Your documents, searched or injected', part: 'knowledge' },
      { kind: 'hook', name: 'Hook', desc: 'A check before or after the model', part: 'hooks' },
    ],
  },
]

/** "+ Add": one button that opens the parts, grouped by job, each with a line on what it does. */
export function AddMenu({ arch }: { arch: Architecture }) {
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const [dragging, setDragging] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const flow = isWorkflow(arch.nodes)
  const hasEnd = arch.nodes.some((n) => n.kind === 'end')

  // Where a part that attaches to something will go: the selected agent or step, else the orchestrator or first step.
  const selected = arch.nodes.find((n) => n.id === arch.selectedId)
  const host = selected && HOST_KINDS.includes(selected.kind) && (flow ? selected.kind !== 'orch' : true)
    ? selected
    : arch.nodes.find((n) => n.kind === (flow ? 'step' : 'orch'))

  const groups = useMemo(() => {
    const t = q.trim().toLowerCase()
    return GROUPS.filter((g) => flow || !g.flowOnly)
      .map((g) => ({ ...g, parts: g.parts.filter((p) => !(p.kind === 'end' && hasEnd) && (!t || `${p.name} ${p.desc} ${g.label}`.toLowerCase().includes(t))) }))
      .filter((g) => g.parts.length)
  }, [q, flow, hasEnd])

  const close = () => { setOpen(false); setQ(''); setDragging(false) }
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); close(); button.current?.focus() } }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [open])

  const add = (kind: NodeKind) => {
    const id = arch.add(kind, arch.selectedId)
    if (id) arch.setSelectedId(id)
    close()
  }
  const where = (p: Part) => FLOW_KINDS.includes(p.kind)
    ? 'Stands on its own. Drag from its edge to draw arrows.'
    : host ? `Adds to ${host.title}` : flow ? 'Add an agent node first' : 'Adds to the orchestrator'
  const first = groups[0]?.parts[0]

  return (
    <div className="relative">
      <button ref={button} type="button" className={open ? 'btn' : 'btn-outline'} aria-haspopup="dialog" aria-expanded={open} onClick={() => (open ? close() : setOpen(true))}>
        + Add
      </button>
      {open && (
        <>
          <div className={`fixed inset-0 z-30 ${dragging ? 'pointer-events-none' : ''}`} onClick={close} aria-hidden />
          <div role="dialog" aria-label="Add a part"
            className={`card fixed inset-x-3 top-20 z-40 flex max-h-[75dvh] flex-col gap-2 overflow-y-auto p-3 md:absolute md:inset-x-auto md:top-auto md:left-0 md:mt-2 md:w-[27rem] ${dragging ? 'pointer-events-none opacity-0' : ''}`}>
            <input autoFocus={typeof window !== 'undefined' && window.matchMedia('(min-width: 768px)').matches} className="field" placeholder="Search parts" aria-label="Search parts" value={q} onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && first) { e.preventDefault(); add(first.kind) } }} />
            <p className="px-1 text-xs text-zinc-500">
              {host ? <>Parts that attach go to <b className="text-zinc-800 dark:text-zinc-200">{host.title}</b>. Select another {flow ? 'agent node or sub-agent' : 'agent'} to change it, or drag a part onto one.</>
                : flow ? 'Add an agent node first: tools, skills and the like attach to one.' : 'Parts that attach go to the orchestrator.'}
            </p>
            {groups.map((g) => (
              <div key={g.label} className="grid gap-0.5">
                <div className="px-2 pt-1 text-xs font-semibold text-zinc-500">{g.label}</div>
                {g.parts.map((p) => (
                  <button key={p.kind} type="button" draggable title={where(p)}
                    className="flex min-h-10 cursor-grab items-center gap-2.5 rounded-lg px-2 py-1.5 text-left hover:bg-zinc-100 focus-visible:bg-zinc-100 dark:hover:bg-zinc-800 dark:focus-visible:bg-zinc-800"
                    onDragStart={(e) => { e.dataTransfer.setData('application/ace-kind', p.kind); e.dataTransfer.effectAllowed = 'copy'; setTimeout(() => setDragging(true), 0) }}
                    onDragEnd={close}
                    onClick={() => add(p.kind)}>
                    {p.part ? <PartDot part={p.part} className="h-2 w-2 shrink-0" /> : <span className="h-2 w-2 shrink-0 rounded-full bg-zinc-400" />}
                    <span className="w-28 shrink-0 text-sm font-semibold md:w-32">{p.name}</span>
                    <span className="text-xs text-zinc-600 dark:text-zinc-400">{p.desc}</span>
                  </button>
                ))}
              </div>
            ))}
            {!groups.length && <p className="px-2 py-3 text-sm text-zinc-500">No part matches “{q}”.</p>}
          </div>
        </>
      )}
    </div>
  )
}
