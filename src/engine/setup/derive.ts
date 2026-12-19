import { BUILTIN_TOOLS } from '../tools/registry'
import { hookProblem, hookReady } from '../agents/rules'
import { DEFAULT_LIMITS, DEFAULT_MEMORY, DEFAULT_RETRIES, DEFAULT_RULE, FORMAT_HINT, HOST_KINDS, type AgentSpec, type GNode, type HookSpec } from './types'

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
    const tools = kids.filter((k) => k.kind === 'tool' && k.builtin)
    return {
      id: n.id,
      name: n.title,
      toolName: n.kind === 'orch' ? 'orchestrator' : unique(slug(n.title), n.id),
      description: n.desc,
      instructions: n.body ?? '',
      ...(n.kind === 'orch' && n.formatHint !== false ? { formatting: FORMAT_HINT } : {}),
      memory: { ...DEFAULT_MEMORY, ...n.memory },
      limits: { ...DEFAULT_LIMITS, ...n.limits },
      skills: kids.filter((k) => k.kind === 'skill').map((k) => ({ name: slug(k.title), description: k.desc, body: k.body ?? '' })),
      builtins: tools.map((k) => k.builtin as string),
      toolRetries: Object.fromEntries(tools.map((k) => [k.builtin as string, k.retries ?? DEFAULT_RETRIES])),
      mcp: kids.filter((k) => k.kind === 'mcp').map((k) => ({
        id: k.id, name: slug(k.title), url: k.url ?? '', retries: k.retries ?? DEFAULT_RETRIES,
        allow: (k.allow ?? '').split(',').map((s) => s.trim()).filter(Boolean),
      })),
      kbs: kids.filter((k) => k.kind === 'kb').map((k) => ({ id: k.id, name: slug(k.title), mode: k.kbMode ?? 'tool', docs: k.docs ?? [], topK: k.topK ?? 3 })),
      hooks: kids.filter((k) => k.kind === 'hook' && !k.disabled).map((k): HookSpec => ({
        id: k.id, name: k.title, type: k.hookType ?? 'llm', event: k.hookEvent ?? 'output', question: k.question ?? '', onFail: k.onFail ?? 'retry', model: k.judgeModel ?? '',
        rule: k.rule ? { ...DEFAULT_RULE, ...k.rule } : undefined, code: k.code, onError: k.onError ?? 'pass',
      })).filter(hookReady),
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
    if (n.kind === 'kb' && !(n.docs ?? []).length) out.push(`${n.title} has no documents yet.`)
    if (n.kind === 'hook' && !n.disabled) { const p = hookProblem(n); if (p) out.push(`${n.title} ${p}`) }
    if (n.parent && !hosts.has(n.parent)) out.push(`${n.title} is attached to something that no longer exists.`)
    if (['skill', 'tool', 'mcp', 'agent', 'kb', 'hook'].includes(n.kind) && !n.parent) out.push(`${n.title} is not attached to an agent.`)
  }
  return out
}

export interface GEdge {
  id: string
  source: string
  target: string
  kind: 'prompt' | 'task' | 'tool' | 'skill' | 'mcp' | 'kb' | 'hook'
  label: string
  /** both: arrows at both ends; into-host: one arrow pointing at the agent (source is the agent); none: a plain line. */
  arrows: 'both' | 'into-host' | 'none'
}

/** The lines drawn between nodes. Most interactions are two-way, so most edges have arrows at both ends. */
export function edgesOf(nodes: GNode[]): GEdge[] {
  const out: GEdge[] = []
  const user = nodes.find((n) => n.kind === 'user')
  const orch = nodes.find((n) => n.kind === 'orch')
  if (user && orch) out.push({ id: 'e-user', source: user.id, target: orch.id, kind: 'prompt', label: 'prompt ⇄ respond', arrows: 'both' })
  for (const n of nodes) {
    if (!n.parent) continue
    const e = (kind: GEdge['kind'], label: string, arrows: GEdge['arrows']) => out.push({ id: `e-${n.id}`, source: n.parent as string, target: n.id, kind, label, arrows })
    if (n.kind === 'agent') e('task', 'task ⇄ result', 'both')
    if (n.kind === 'tool') e('tool', 'call ⇄ result', 'both')
    if (n.kind === 'mcp') e('mcp', 'call ⇄ result', 'both')
    if (n.kind === 'skill') e('skill', 'load ⇄ inject', 'both')
    if (n.kind === 'kb') n.kbMode === 'inject' ? e('kb', 'injects every turn', 'into-host') : e('kb', 'query ⇄ passages', 'both')
    if (n.kind === 'hook') e('hook', HOOK_EDGE[n.hookEvent ?? 'output'], 'none')
  }
  return out
}

const HOOK_EDGE: Record<string, string> = { turn_start: 'checks messages', tool_call: 'checks tool calls', tool_result: 'checks tool results', output: 'checks the answer' }

/** Which nodes took part in a turn, for highlighting on the canvas. Works from the recorded API calls. */
export function usedNodeIds(nodes: GNode[], calls: import('../providers').CallRecord[], hookSteps: string[] = []): Set<string> {
  const used = new Set<string>()
  // Rule and code hooks make no API call; the turn's step list says which ones ran.
  for (const id of hookSteps) { const h = id.split(':')[2]; if (h && nodes.some((n) => n.id === h)) used.add(h) }
  if (!calls.length) return used
  const user = nodes.find((n) => n.kind === 'user')
  if (user) used.add(user.id)
  for (const c of calls) {
    const agent = c.meta?.agentId
    if (!agent) continue
    used.add(agent)
    const kids = nodes.filter((n) => n.parent === agent)
    if (c.meta?.hookId) used.add(c.meta.hookId)
    for (const k of kids) if (k.kind === 'kb' && k.kbMode === 'inject') used.add(k.id)
    for (const p of c.response?.parts ?? []) {
      if (p.type !== 'tool_call') continue
      for (const k of kids) {
        if (k.kind === 'tool' && k.builtin === p.name) used.add(k.id)
        if (k.kind === 'skill' && p.name === 'load_skill' && p.args.name === slug(k.title)) used.add(k.id)
        if (k.kind === 'mcp' && p.name.startsWith(`${slug(k.title)}__`)) used.add(k.id)
        if (k.kind === 'kb' && p.name === `search_${slug(k.title)}`) used.add(k.id)
      }
    }
  }
  return used
}

export const NODE_W = 200
/** Height used for spacing. Real nodes are about 70 high, so this leaves a small gap. */
export const NODE_H = 80
const GAP = 24

const overlaps = (a: { x: number; y: number }, b: { x: number; y: number }, gap = GAP) =>
  a.x < b.x + NODE_W + gap && b.x < a.x + NODE_W + gap && a.y < b.y + NODE_H + gap && b.y < a.y + NODE_H + gap

/** The nearest free spot at or below (x, y), so a new node never lands on top of another. */
export function freeSpot(nodes: GNode[], x: number, y: number): { x: number; y: number } {
  let p = { x, y }
  for (let i = 0; i < 60 && nodes.some((n) => overlaps(p, n)); i++) p = { x, y: p.y + NODE_H + GAP }
  return p
}

/**
 * Default positions, built so that nothing overlaps:
 * the orchestrator's own items sit in a row at the top, the sub-agents form a column below that row,
 * each sub-agent has its own items stacked to its right, and the orchestrator and user are centred on the column.
 */
export function tidy(nodes: GNode[]): GNode[] {
  const pos = new Map<string, { x: number; y: number }>()
  const orch = nodes.find((n) => n.kind === 'orch')
  const user = nodes.find((n) => n.kind === 'user')
  const agents = nodes.filter((n) => n.kind === 'agent')
  const ORCH_X = 400
  const AGENT_X = ORCH_X + NODE_W + 160
  const KID_X = AGENT_X + NODE_W + 100
  const STEP = NODE_H + GAP
  const own = orch ? nodes.filter((n) => n.parent === orch.id && n.kind !== 'agent') : []

  let top = 60
  own.forEach((k, i) => pos.set(k.id, { x: ORCH_X + i * (NODE_W + 40), y: top }))
  if (own.length) top += NODE_H + 100

  let y = top
  for (const a of agents) {
    const kids = nodes.filter((k) => k.parent === a.id)
    const height = Math.max(NODE_H, kids.length * STEP - GAP)
    pos.set(a.id, { x: AGENT_X, y: y + (height - NODE_H) / 2 })
    kids.forEach((k, j) => pos.set(k.id, { x: KID_X, y: y + j * STEP }))
    y += height + 70
  }
  const bottom = Math.max(top + NODE_H, y - 70)
  const oy = Math.max(top, Math.round((top + bottom) / 2 - NODE_H / 2))
  if (orch) pos.set(orch.id, { x: ORCH_X, y: oy })
  if (user) pos.set(user.id, { x: 40, y: oy })
  return nodes.map((n) => ({ ...n, ...(pos.get(n.id) ?? {}) }))
}
