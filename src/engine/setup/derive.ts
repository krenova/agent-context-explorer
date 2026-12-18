import { BUILTIN_TOOLS } from '../tools/registry'
import { HOST_KINDS, type AgentSpec, type GNode } from './types'

export const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'agent'

/** Builds the runnable orchestrator (with its sub-agents) from the graph. Null if there is no orchestrator. */
export function specFromGraph(nodes: GNode[]): AgentSpec | null {
  const orch = nodes.find((n) => n.kind === 'orch')
  if (!orch) return null
  const used = new Set<string>()
  const unique = (base: string, id: string) => {
    let name = base
    if (used.has(name)) name = `${base}_${slug(id)}`
    used.add(name)
    return name
  }
  const build = (n: GNode): AgentSpec => {
    const kids = nodes.filter((k) => k.parent === n.id)
    return {
      id: n.id,
      name: n.title,
      toolName: n.kind === 'orch' ? 'orchestrator' : unique(slug(n.title), n.id),
      description: n.desc,
      instructions: n.body ?? '',
      skills: kids.filter((k) => k.kind === 'skill').map((k) => ({ name: slug(k.title), description: k.desc, body: k.body ?? '' })),
      builtins: kids.filter((k) => k.kind === 'tool' && k.builtin).map((k) => k.builtin as string),
      mcp: kids.filter((k) => k.kind === 'mcp').map((k) => ({
        id: k.id, name: slug(k.title), url: k.url ?? '',
        allow: (k.allow ?? '').split(',').map((s) => s.trim()).filter(Boolean),
      })),
      subagents: kids.filter((k) => k.kind === 'agent').map(build),
    }
  }
  return build(orch)
}

/** Problems that would stop a run or surprise the user. Shown on the canvas, not thrown. */
export function validate(nodes: GNode[]): string[] {
  const out: string[] = []
  const orchs = nodes.filter((n) => n.kind === 'orch')
  if (orchs.length !== 1) out.push(orchs.length === 0 ? 'There is no orchestrator.' : 'There is more than one orchestrator.')
  const hosts = new Set(nodes.filter((n) => HOST_KINDS.includes(n.kind)).map((n) => n.id))
  for (const n of nodes) {
    if (n.kind === 'agent' && !n.desc.trim()) out.push(`${n.title} has no description, so the orchestrator will not know when to use it.`)
    if (n.kind === 'mcp' && !(n.url ?? '').startsWith('http')) out.push(`${n.title} has no server URL.`)
    if (n.kind === 'tool' && (!n.builtin || !BUILTIN_TOOLS[n.builtin])) out.push(`${n.title} is not a known built-in tool.`)
    if (n.parent && !hosts.has(n.parent)) out.push(`${n.title} is attached to something that no longer exists.`)
    if (['skill', 'tool', 'mcp', 'agent'].includes(n.kind) && !n.parent) out.push(`${n.title} is not attached to an agent.`)
  }
  return out
}

export interface GEdge {
  id: string
  source: string
  target: string
  kind: 'prompt' | 'task' | 'tool' | 'skill' | 'mcp'
  label: string
}

/** The lines drawn between nodes. Every interaction is two-way, so every edge has arrows at both ends. */
export function edgesOf(nodes: GNode[]): GEdge[] {
  const out: GEdge[] = []
  const user = nodes.find((n) => n.kind === 'user')
  const orch = nodes.find((n) => n.kind === 'orch')
  if (user && orch) out.push({ id: 'e-user', source: user.id, target: orch.id, kind: 'prompt', label: 'prompt ⇄ respond' })
  for (const n of nodes) {
    if (!n.parent) continue
    if (n.kind === 'agent') out.push({ id: `e-${n.id}`, source: n.parent, target: n.id, kind: 'task', label: 'task ⇄ result' })
    if (n.kind === 'tool') out.push({ id: `e-${n.id}`, source: n.parent, target: n.id, kind: 'tool', label: 'call ⇄ result' })
    if (n.kind === 'mcp') out.push({ id: `e-${n.id}`, source: n.parent, target: n.id, kind: 'mcp', label: 'call ⇄ result' })
    if (n.kind === 'skill') out.push({ id: `e-${n.id}`, source: n.parent, target: n.id, kind: 'skill', label: 'load ⇄ inject' })
  }
  return out
}

/** Which nodes took part in a turn, for highlighting on the canvas. Works from the recorded API calls. */
export function usedNodeIds(nodes: GNode[], calls: import('../providers').CallRecord[]): Set<string> {
  const used = new Set<string>()
  if (!calls.length) return used
  const user = nodes.find((n) => n.kind === 'user')
  if (user) used.add(user.id)
  for (const c of calls) {
    const agent = c.meta?.agentId
    if (!agent) continue
    used.add(agent)
    const kids = nodes.filter((n) => n.parent === agent)
    for (const p of c.response?.parts ?? []) {
      if (p.type !== 'tool_call') continue
      for (const k of kids) {
        if (k.kind === 'tool' && k.builtin === p.name) used.add(k.id)
        if (k.kind === 'skill' && p.name === 'load_skill' && p.args.name === slug(k.title)) used.add(k.id)
        if (k.kind === 'mcp' && p.name.startsWith(`${slug(k.title)}__`)) used.add(k.id)
      }
    }
  }
  return used
}

/** Default positions: user on the left, orchestrator in the middle, agents in a column, each agent's own items to its right. */
export function tidy(nodes: GNode[]): GNode[] {
  const pos = new Map<string, { x: number; y: number }>()
  const orch = nodes.find((n) => n.kind === 'orch')
  const user = nodes.find((n) => n.kind === 'user')
  const agents = nodes.filter((n) => n.kind === 'agent')
  const rowH = (a: GNode) => Math.max(240, nodes.filter((k) => k.parent === a.id).length * 84 + 60)
  const total = agents.reduce((s, a) => s + rowH(a), 0)
  const oy = Math.max(300, 100 + total / 2 - 40)
  if (orch) pos.set(orch.id, { x: 400, y: oy })
  if (user) pos.set(user.id, { x: 40, y: oy })
  if (orch) nodes.filter((n) => n.parent === orch.id && n.kind !== 'agent').forEach((k, i) => pos.set(k.id, { x: 400 + i * 240, y: oy - 200 }))
  let y = 100
  for (const a of agents) {
    pos.set(a.id, { x: 800, y: y + 60 })
    nodes.filter((k) => k.parent === a.id).forEach((k, j) => pos.set(k.id, { x: 1100, y: y + 20 + j * 84 }))
    y += rowH(a)
  }
  return nodes.map((n) => ({ ...n, ...(pos.get(n.id) ?? {}) }))
}
