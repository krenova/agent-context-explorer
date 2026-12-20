import { useCallback, useEffect, useState } from 'react'
import { DEFAULT_PRESET, presetGraph } from '../../engine/samples/presets'
import { freeSpot, tidy } from '../../engine/setup/derive'
import { DEFAULT_LIMITS, DEFAULT_MEMORY, FLOW_KINDS, HOST_KINDS, isWorkflow, type FlowLink, type GNode, type NodeKind } from '../../engine/setup/types'
import { BUILTIN_TOOLS } from '../../engine/tools/registry'

const KEY = 'ace-arch-v1'

function load(): GNode[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as GNode[] | null
    if (Array.isArray(raw) && (raw.some((n) => n.kind === 'orch') || isWorkflow(raw))) return withDefaults(raw)
  } catch { /* fall through to the sample */ }
  return tidy(presetGraph(DEFAULT_PRESET))
}

/** Older saved graphs lack the newer fields; fill them in so every node can be edited. */
export function withDefaults(ns: GNode[]): GNode[] {
  return ns.map((n) => HOST_KINDS.includes(n.kind)
    ? { ...n, memory: { ...DEFAULT_MEMORY, ...n.memory }, limits: { ...DEFAULT_LIMITS, ...n.limits } } : n)
}

const PREFIX: Record<NodeKind, string> = { user: 'U', orch: 'O', agent: 'A', skill: 'S', tool: 'T', mcp: 'M', kb: 'K', hook: 'H', step: 'P', router: 'R', end: 'E', fork: 'F', join: 'J' }
export const TOOL_LABELS: Record<string, string> = { calculator: 'Calculator', get_current_time: 'Clock' }

function nextId(nodes: GNode[], kind: NodeKind) {
  let i = nodes.filter((n) => n.kind === kind).length + 1
  while (nodes.some((n) => n.id === `${PREFIX[kind]}${i}`)) i++
  return `${PREFIX[kind]}${i}`
}

function defaults(kind: NodeKind, nodes: GNode[], id: string): Omit<GNode, 'x' | 'y' | 'parent'> {
  switch (kind) {
    case 'agent': return {
      id, kind, title: 'New agent', desc: 'Delegate a task to this agent. Returns the final answer only.',
      body: 'You are a helpful sub-agent. Do the task you are given and reply with the answer only.',
    }
    case 'skill': return {
      id, kind, title: 'New skill', desc: 'Say when to use this skill.',
      body: '# New skill\n\nWrite the instructions the agent should follow once it loads this skill.',
    }
    case 'tool': {
      const name = Object.keys(BUILTIN_TOOLS).find((b) => !nodes.some((n) => n.kind === 'tool' && n.builtin === b)) ?? 'calculator'
      return { id, kind, title: TOOL_LABELS[name] ?? name, desc: BUILTIN_TOOLS[name]?.description ?? '', builtin: name }
    }
    case 'mcp': return { id, kind, title: 'MCP server', desc: 'Tools from a remote MCP server.', url: '', allow: '' }
    case 'kb': return { id, kind, title: 'Knowledge base', desc: 'Documents the agent can draw on.', kbMode: 'tool', topK: 3, docs: [] }
    case 'hook': return {
      id, kind, title: 'Output check', desc: 'An LLM judge.', hookEvent: 'output', onFail: 'retry',
      question: 'Is the answer accurate, on topic and free of anything harmful?', judgeModel: '',
    }
    case 'step': return {
      id, kind, title: 'New agent', desc: 'An agent in the workflow.', input: 'last', passOn: 'output', sees: 'conversation',
      body: 'You are one agent in a workflow. Do your part with the text you are given and reply with the result only.',
    }
    case 'router': return {
      id, kind, title: 'Router', desc: 'Picks the next node.',
      body: 'Decide which kind of request this is.', next: [],
    }
    case 'end': return { id, kind, title: 'End', desc: 'The answer you see.' }
    case 'fork': return { id, kind, title: 'Parallel', desc: 'Runs every branch at the same time.', next: [] }
    case 'join': return { id, kind, title: 'Join', desc: 'Waits for every branch and combines them.', next: [] }
    default: return { id, kind, title: kind, desc: '' }
  }
}

/** Where a new node goes: next to its host, on the first spot that does not touch another node. */
function placeNear(host: GNode, kind: NodeKind, nodes: GNode[]) {
  const kids = nodes.filter((n) => n.parent === host.id)
  if (kind === 'agent') {
    const agents = nodes.filter((n) => n.kind === 'agent')
    return freeSpot(nodes, agents[0]?.x ?? host.x + 360, agents.length ? Math.max(...agents.map((a) => a.y)) + 140 : host.y)
  }
  if (host.kind === 'orch') return freeSpot(nodes, host.x + kids.filter((k) => k.kind !== 'agent').length * 240, host.y - 220)
  return freeSpot(nodes, host.x + 300, host.y - 40 + kids.length * 100)
}

export function useArchitecture() {
  const [nodes, setNodes] = useState<GNode[]>(load)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  /** Goes up each time the whole graph is replaced, so the canvas can fit the new one on screen. */
  const [generation, setGeneration] = useState(0)
  useEffect(() => { localStorage.setItem(KEY, JSON.stringify(nodes)) }, [nodes])

  const update = useCallback((id: string, patch: Partial<GNode>) => setNodes((ns) => ns.map((n) => (n.id === id ? { ...n, ...patch } : n))), [])

  /** Adds a node under `hostId` (agents always go under the orchestrator). Returns the new id. */
  const add = useCallback((kind: NodeKind, hostId?: string | null, at?: { x: number; y: number }) => {
    let created = ''
    setNodes((ns) => {
      if (FLOW_KINDS.includes(kind)) {
        // Workflow nodes stand on their own, to the right of the rightmost one.
        if (kind === 'end' && ns.some((n) => n.kind === 'end')) return ns
        const id = nextId(ns, kind)
        created = id
        const flow = ns.filter((n) => FLOW_KINDS.includes(n.kind) || n.kind === 'user')
        const pos = at ?? freeSpot(ns, Math.max(0, ...flow.map((n) => n.x)) + 290, flow[0]?.y ?? 120)
        return [...ns, { ...defaults(kind, ns, id), ...pos }]
      }
      if (isWorkflow(ns)) {
        // Leaves and sub-agents attach to the selected step or sub-agent, else to the first step.
        const host = ns.find((n) => n.id === hostId && (n.kind === 'step' || n.kind === 'agent')) ?? ns.find((n) => n.kind === 'step')
        if (!host) return ns
        const id = nextId(ns, kind)
        created = id
        const kids = ns.filter((n) => n.parent === host.id)
        return [...ns, { ...defaults(kind, ns, id), parent: host.id, ...(at ?? freeSpot(ns, host.x, host.y + 190 + kids.length * 104)) }]
      }
      const orch = ns.find((n) => n.kind === 'orch')
      const chosen = ns.find((n) => n.id === hostId && HOST_KINDS.includes(n.kind))
      const host = kind === 'agent' ? orch : chosen ?? orch
      if (!host) return ns
      const id = nextId(ns, kind)
      created = id
      const pos = at ?? placeNear(host, kind, ns)
      return [...ns, { ...defaults(kind, ns, id), parent: host.id, ...pos }]
    })
    return created
  }, [])

  const remove = useCallback((id: string) => {
    setNodes((ns) => {
      const target = ns.find((n) => n.id === id)
      if (!target || target.kind === 'orch' || target.kind === 'user') return ns
      const doomed = new Set([id])
      let grew = true
      while (grew) { grew = false; for (const n of ns) if (n.parent && doomed.has(n.parent) && !doomed.has(n.id)) { doomed.add(n.id); grew = true } }
      // Arrows into a removed node go too.
      return ns.filter((n) => !doomed.has(n.id)).map((n) => (n.next?.some((l) => doomed.has(l.to)) ? { ...n, next: n.next.filter((l) => !doomed.has(l.to)) } : n))
    })
    setSelectedId(null)
  }, [])

  /** Adds a one-way workflow arrow. From a router it becomes a new route. Duplicates and arrows into Start are ignored. */
  const link = useCallback((from: string, to: string) => {
    setNodes((ns) => {
      const a = ns.find((n) => n.id === from)
      const b = ns.find((n) => n.id === to)
      if (!a || !b || a.id === b.id || b.kind === 'user' || a.kind === 'end') return ns
      if (!(a.kind === 'user' || FLOW_KINDS.includes(a.kind)) || !FLOW_KINDS.includes(b.kind)) return ns
      const links = a.next ?? []
      if (links.some((l) => l.to === to)) return ns
      let i = links.length + 1
      while (links.some((l) => l.id === `L${i}`)) i++
      const l: FlowLink = { id: `L${i}`, to, ...(a.kind === 'router' ? { route: b.title.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, ''), routeDesc: '' } : {}) }
      return ns.map((n) => (n.id === from ? { ...n, next: [...links, l] } : n))
    })
  }, [])

  return {
    nodes, selectedId, setSelectedId, update, add, remove, link,
    setNodes,
    tidyUp: () => setNodes((ns) => tidy(ns)),
    /** Replaces the whole graph (opening a saved setup or session). */
    replace: (ns: GNode[]) => { setNodes(withDefaults(ns)); setSelectedId(null); setGeneration((g) => g + 1) },
    reset: () => { setNodes(tidy(presetGraph(DEFAULT_PRESET))); setSelectedId(null); setGeneration((g) => g + 1) },
    generation,
  }
}

export type Architecture = ReturnType<typeof useArchitecture>
