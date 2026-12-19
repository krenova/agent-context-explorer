import {
  Background, BackgroundVariant, ConnectionMode, Controls, MarkerType, ReactFlow, ReactFlowProvider, useReactFlow,
  type Connection, type Edge, type OnNodeDrag, type ReactFlowInstance,
} from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { useEffect, useMemo, useState } from 'react'
import { edgesOf, NODE_H, NODE_W, specFromGraph, usedNodeIds, validate } from '../../engine/setup/derive'
import { FLOW_KINDS, HOST_KINDS, isWorkflow, type GNode, type NodeKind } from '../../engine/setup/types'
import { flowPathOf } from '../../engine/tracing/live'
import type { Turn } from '../../engine/tracing/model'
import type { ConnectionSettings } from '../connections/useConnection'
import { useAccentHex } from '../settings/appearance'
import { ResizeHandle } from '../../shared/ResizeHandle'
import { usePanelWidth } from '../../shared/usePanelWidth'
import { useBreakpoint } from '../../shared/useBreakpoint'
import { ArchNode, type ArchFlowNode } from './ArchNode'
import { NodePanel } from './NodePanel'
import { RoundTripEdge } from './RoundTripEdge'
import type { Architecture } from './useArchitecture'

const nodeTypes = { arch: ArchNode }
const edgeTypes = { roundtrip: RoundTripEdge }
/** Space in pixels kept between the diagram and every edge of the canvas when fitting. */
const FIT_MARGIN = 56

/** Zooms and centres the diagram so that all nodes are visible with a clear margin on every side. */
function fitDiagram(rf: ReactFlowInstance<ArchFlowNode>, animate = true) {
  const el = document.querySelector('.react-flow')
  const nodes = rf.getNodes()
  if (!el || !nodes.length) return
  const { width: W, height: H } = el.getBoundingClientRect()
  const b = rf.getNodesBounds(nodes)
  if (!b.width || !b.height || W <= 2 * FIT_MARGIN || H <= 2 * FIT_MARGIN) return
  const zoom = Math.min((W - 2 * FIT_MARGIN) / b.width, (H - 2 * FIT_MARGIN) / b.height, 1.2)
  void rf.setViewport(
    { zoom, x: (W - b.width * zoom) / 2 - b.x * zoom, y: (H - b.height * zoom) / 2 - b.y * zoom },
    { duration: animate ? 250 : 0 },
  )
}

function useDark() {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'))
  useEffect(() => {
    const o = new MutationObserver(() => setDark(document.documentElement.classList.contains('dark')))
    o.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
    return () => o.disconnect()
  }, [])
  return dark
}

const FLOW_PALETTE: { kind: NodeKind; label: string }[] = [
  { kind: 'step', label: 'Step' }, { kind: 'router', label: 'Router' }, { kind: 'fork', label: 'Parallel' }, { kind: 'join', label: 'Join' }, { kind: 'end', label: 'End' },
  { kind: 'agent', label: 'Sub-agent' }, { kind: 'skill', label: 'Skill' }, { kind: 'tool', label: 'Tool' },
  { kind: 'mcp', label: 'MCP' }, { kind: 'kb', label: 'Knowledge' }, { kind: 'hook', label: 'Hook' },
]

const PALETTE: { kind: NodeKind; label: string }[] = [
  { kind: 'agent', label: 'Sub-agent' }, { kind: 'skill', label: 'Skill' }, { kind: 'tool', label: 'Tool' }, { kind: 'mcp', label: 'MCP server' },
  { kind: 'kb', label: 'Knowledge base' }, { kind: 'hook', label: 'Hook' },
]

const DASH: Record<string, string | undefined> = { flow: undefined, prompt: undefined, task: undefined, tool: undefined, mcp: '2 4', skill: '6 4', kb: '1 4', hook: '8 3 2 3' }

/** Which sides of the two nodes the line should leave from and arrive at. */
function sides(a: GNode, b: GNode) {
  const dx = b.x - a.x
  const dy = b.y - a.y
  if (Math.abs(dy) > Math.abs(dx) * 1.2) return dy > 0 ? { s: 'b', t: 't' } : { s: 't', t: 'b' }
  return dx >= 0 ? { s: 'r', t: 'l' } : { s: 'l', t: 'r' }
}

function Canvas({ arch, turn }: { arch: Architecture; turn: Turn | null }) {
  const { nodes, selectedId, setSelectedId, update, add } = arch
  const rf = useReactFlow<ArchFlowNode>()
  const dark = useDark()
  const accent = useAccentHex()
  const flow = isWorkflow(nodes)
  // Workflows: the nodes the selected turn went through, in order, from Start to End.
  const path = useMemo(() => {
    if (!turn || !flow) return [] as string[]
    const start = nodes.find((n) => n.kind === 'user')?.id
    const end = nodes.find((n) => n.kind === 'end')?.id
    const mid = flowPathOf(turn.steps)
    return [...(start ? [start] : []), ...mid, ...(end && turn.stoppedBy === 'done' && mid.length ? [end] : [])]
  }, [turn, flow, nodes])
  // Arrows the turn took: from each node to the next one in the path. Parallel branches interleave, so also
  // every arrow out of a Parallel node to a branch that ran, and every arrow into a Join from a step that ran first.
  const hotPairs = useMemo(() => {
    const hot = new Set(path.slice(1).map((id, i) => `${path[i]}>${id}`))
    const kind = new Map(nodes.map((n) => [n.id, n.kind]))
    path.forEach((id, i) => {
      for (const l of nodes.find((n) => n.id === id)?.next ?? []) {
        const j = path.indexOf(l.to, i + 1)
        if (j > i && (kind.get(id) === 'fork' || kind.get(l.to) === 'join')) hot.add(`${id}>${l.to}`)
      }
    })
    return hot
  }, [path, nodes])
  const used = useMemo(() => (turn ? usedNodeIds(nodes, turn.calls, (turn.steps ?? []).filter((st) => st.kind === 'hook').map((st) => st.id), path) : new Set<string>()), [nodes, turn, path])

  const flowNodes: ArchFlowNode[] = useMemo(() => nodes.map((n) => {
    const order = path.flatMap((id, i) => (id === n.id && n.kind !== 'user' && n.kind !== 'end' ? [i] : []))
    return {
      id: n.id, type: 'arch', position: { x: n.x, y: n.y }, selected: n.id === selectedId,
      data: { node: n, used: used.has(n.id), dim: !!turn && !used.has(n.id), flow, order },
    }
  }), [nodes, selectedId, used, turn, flow, path])

  const flowEdges: Edge[] = useMemo(() => edgesOf(nodes).map((e) => {
    const a = nodes.find((n) => n.id === e.source)!
    const b = nodes.find((n) => n.id === e.target)!
    const back = e.kind === 'flow' && b.x < a.x - 20
    // An arrow that goes back (a loop) arcs over the top, so it does not sit on the forward arrow.
    const sd = back ? { s: 't', t: 't' } : sides(a, b)
    const hot = e.kind === 'flow' ? hotPairs.has(`${e.source}>${e.target}`) : used.has(e.source) && used.has(e.target)
    const focus = selectedId === e.source || selectedId === e.target
    const color = hot ? accent : dark ? '#71717a' : '#a1a1aa'
    const marker = { type: MarkerType.ArrowClosed, color, width: 16, height: 16 }
    if (e.arrows === 'both') {
      // A round trip (task and result, call and result): two arrows that form a small loop.
      const [out, back = ''] = e.label.split(' ⇄ ')
      return {
        id: e.id, source: e.source, target: e.target, sourceHandle: sd.s, targetHandle: sd.t, type: 'roundtrip', animated: hot,
        data: { out, back, color, showLabels: focus || hot, labelColor: dark ? '#d4d4d8' : '#52525b', labelBg: dark ? '#18181b' : '#fafafa', dash: DASH[e.kind], width: hot ? 2 : 1.5 },
      }
    }
    return {
      id: e.id, source: e.source, target: e.target, sourceHandle: sd.s, targetHandle: sd.t,
      markerStart: e.arrows === 'none' || e.arrows === 'forward' ? undefined : marker, markerEnd: e.arrows === 'forward' ? marker : undefined,
      label: focus || hot || (e.kind === 'flow' && e.label) ? e.label : undefined, animated: hot,
      style: { stroke: color, strokeWidth: hot ? 2 : 1.5, strokeDasharray: DASH[e.kind] },
      labelStyle: { fontSize: 11, fill: dark ? '#d4d4d8' : '#52525b' },
      labelBgStyle: { fill: dark ? '#18181b' : '#fafafa' },
    }
  }), [nodes, used, selectedId, dark, accent, hotPairs])

  /** The agent or orchestrator whose box contains this point, if any. */
  const hostAt = (x: number, y: number, except?: string) =>
    nodes.find((n) => HOST_KINDS.includes(n.kind) && n.id !== except && x >= n.x && x <= n.x + NODE_W && y >= n.y && y <= n.y + NODE_H)

  const onNodeDragStop: OnNodeDrag<ArchFlowNode> = (_e, node) => {
    const g = nodes.find((n) => n.id === node.id)
    if (!g) return
    const patch: Partial<GNode> = { x: Math.round(node.position.x), y: Math.round(node.position.y) }
    if (['skill', 'tool', 'mcp', 'kb', 'hook'].includes(g.kind)) {
      const host = hostAt(node.position.x + NODE_W / 2, node.position.y + NODE_H / 2, g.id)
      if (host && host.id !== g.parent) patch.parent = host.id
    }
    update(g.id, patch)
  }

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault()
    const kind = e.dataTransfer.getData('application/ace-kind') as NodeKind
    if (!kind) return
    const p = rf.screenToFlowPosition({ x: e.clientX, y: e.clientY })
    const host = hostAt(p.x, p.y)
    const id = add(kind, host?.id ?? selectedId, { x: Math.round(p.x - NODE_W / 2), y: Math.round(p.y - NODE_H / 2) })
    if (id) setSelectedId(id)
  }

  return (
    <ReactFlow<ArchFlowNode>
      nodes={flowNodes} edges={flowEdges} nodeTypes={nodeTypes} edgeTypes={edgeTypes} className={dark ? 'dark' : 'light'}
      connectionMode={ConnectionMode.Loose} nodesConnectable={flow} elementsSelectable
      onConnect={(c: Connection) => { if (c.source && c.target) arch.link(c.source, c.target) }}
      onInit={(inst) => setTimeout(() => fitDiagram(inst, false), 80)}
      minZoom={0.3} maxZoom={1.8} deleteKeyCode={null} proOptions={{ hideAttribution: true }}
      onNodeClick={(_e, n) => setSelectedId(n.id)} onPaneClick={() => setSelectedId(null)}
      onNodeDragStop={onNodeDragStop}
      onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'copy' }} onDrop={onDrop}
    >
      <Background variant={BackgroundVariant.Dots} gap={20} size={1} />
      <Controls showInteractive={false} />
    </ReactFlow>
  )
}

function Toolbar({ arch, onConfig, config, canvasKey, refit, library }: { arch: Architecture; onConfig: () => void; config: boolean; canvasKey: number; refit: () => void; library?: React.ReactNode }) {
  void canvasKey
  const host = arch.nodes.find((n) => n.id === arch.selectedId && HOST_KINDS.includes(n.kind))
  const flow = isWorkflow(arch.nodes)
  const palette = flow ? FLOW_PALETTE.filter((p) => p.kind !== 'end' || !arch.nodes.some((n) => n.kind === 'end')) : PALETTE
  return (
    // On a phone the toolbar is one row that scrolls sideways.
    <div className="-mx-1 flex items-center gap-2 overflow-x-auto px-1 pb-1 md:mx-0 md:flex-wrap md:overflow-visible md:px-0 md:pb-0 [&>*]:shrink-0">
      {library}
      <span className="mx-1 h-5 w-px bg-zinc-200 dark:bg-zinc-700" />
      <span className="label mr-1 hidden md:inline">Add</span>
      {palette.map((p) => (
        <button key={p.kind} className="btn-outline cursor-grab" draggable
          title={flow
            ? (FLOW_KINDS.includes(p.kind) ? 'Click to add, then drag from the edge of one node to another to draw an arrow' : `Click to add${host ? ` to ${host.title}` : ' to the first step'}, or drag onto a step or sub-agent`)
            : `Click to add${host ? ` to ${host.title}` : ' to the orchestrator'}, or drag onto an agent`}
          onDragStart={(e) => { e.dataTransfer.setData('application/ace-kind', p.kind); e.dataTransfer.effectAllowed = 'copy' }}
          onClick={() => { const id = arch.add(p.kind, arch.selectedId); if (id) arch.setSelectedId(id) }}>
          + {p.label}
        </button>
      ))}
      <span className="mx-1 h-5 w-px bg-zinc-200 dark:bg-zinc-700" />
      <button className="btn-outline" onClick={() => { arch.tidyUp(); refit() }}>Tidy</button>
      <button className="btn-outline" onClick={refit}>Fit</button>
      <button className={config ? 'btn' : 'btn-outline'} onClick={onConfig}>Config</button>
    </div>
  )
}

function Inner({ arch, turn, onClearTurn, conn, library }: { arch: Architecture; turn: Turn | null; onClearTurn: () => void; conn?: ConnectionSettings; library?: React.ReactNode }) {
  const rf = useReactFlow<ArchFlowNode>()
  const [config, setConfig] = useState(false)
  const panel = usePanelWidth('ace-w-archpanel', 340, 260, 640)
  const selected = arch.nodes.find((n) => n.id === arch.selectedId) ?? null
  const problems = useMemo(() => validate(arch.nodes), [arch.nodes])
  const spec = useMemo(() => specFromGraph(arch.nodes), [arch.nodes])
  const refit = () => setTimeout(() => fitDiagram(rf), 80)
  // A different architecture was loaded (a session, a built-in one, a saved one): fit it on screen.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { refit() }, [arch.generation])
  const bp = useBreakpoint()
  const closePanel = () => { setConfig(false); arch.setSelectedId(null) }
  const panelBody = config
    ? (
      <div className="grid gap-3 p-4">
        <div className="label">Config (what the agents are built from)</div>
        <pre className="code max-h-none">{JSON.stringify(spec, null, 2)}</pre>
        <button className="btn-outline" onClick={() => navigator.clipboard.writeText(JSON.stringify(spec, null, 2))}>Copy</button>
      </div>
    )
    : selected && <NodePanel key={selected.id} arch={arch} node={selected} conn={conn} />

  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <Toolbar arch={arch} config={config} onConfig={() => setConfig((c) => !c)} canvasKey={0} refit={refit} library={library} />
      {turn && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs text-indigo-900 dark:border-indigo-900 dark:bg-indigo-950/40 dark:text-indigo-200">
          <span className="h-2 w-2 rounded-full bg-indigo-500" />
          <span>Highlighting the parts used in turn {turn.n}. Unselect the turn in the Conversation tab, or clear it here.</span>
          <button className="ml-auto rounded-md px-2 py-0.5 font-semibold hover:bg-indigo-100 dark:hover:bg-indigo-900/60" onClick={onClearTurn}>Clear highlight</button>
        </div>
      )}
      {problems.length > 0 && (
        <ul className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200">
          {problems.map((p) => <li key={p}>{p}</li>)}
        </ul>
      )}
      <div className="flex min-h-0 flex-1 gap-4">
        <div className="card min-w-0 flex-1 overflow-hidden"><Canvas arch={arch} turn={turn} /></div>
        {(selected || config) && bp === 'desktop' && (
          <>
            <ResizeHandle label="Resize the edit panel" width={panel.width} onResize={panel.setWidth} onReset={panel.reset} />
            <aside className="card shrink-0 overflow-y-auto" style={{ width: panel.width }}>{panelBody}</aside>
          </>
        )}
        {(selected || config) && bp !== 'desktop' && (
          // Phones: a sheet from the bottom. Tablets: a drawer from the right. The canvas stays visible behind it.
          <div className={`fixed z-40 flex flex-col border-zinc-200 bg-white shadow-2xl dark:border-zinc-800 dark:bg-zinc-900 ${bp === 'phone'
            ? 'inset-x-0 bottom-0 max-h-[75dvh] rounded-t-2xl border-t'
            : 'inset-y-0 right-0 w-[min(440px,92vw)] border-l'}`} role="dialog" aria-label={config ? 'Config' : 'Edit node'}>
            <div className="flex items-center justify-between border-b border-zinc-100 px-4 py-2 dark:border-zinc-800">
              {bp === 'phone' && <span className="absolute left-1/2 top-1.5 h-1 w-10 -translate-x-1/2 rounded-full bg-zinc-300 dark:bg-zinc-700" aria-hidden />}
              <span className="label">{config ? 'Config' : 'Edit'}</span>
              <button className="btn-outline px-3 py-1" onClick={closePanel}>Done</button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">{panelBody}</div>
          </div>
        )}
      </div>
    </div>
  )
}

export function ArchitectureTab({ arch, turn, onClearTurn, conn, library }: { arch: Architecture; turn: Turn | null; onClearTurn: () => void; conn?: ConnectionSettings; library?: React.ReactNode }) {
  return <ReactFlowProvider><Inner arch={arch} turn={turn} onClearTurn={onClearTurn} conn={conn} library={library} /></ReactFlowProvider>
}
