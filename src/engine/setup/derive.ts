import { BUILTIN_TOOLS } from '../tools/registry'
import { hookProblem, hookReady } from '../agents/rules'
import { DEFAULT_LIMITS, DEFAULT_MAX_STEPS, DEFAULT_MEMORY, DEFAULT_RETRIES, DEFAULT_RULE, FLOW_KINDS, FORMAT_HINT, HOST_KINDS, isWorkflow, VAR_NAME, type AgentSpec, type FlowCond, type GNode, type HookSpec } from './types'

export const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'agent'

/** Builds the runnable orchestrator (with its sub-agents) from the graph. Null if there is no orchestrator. */
export function specFromGraph(nodes: GNode[]): AgentSpec | null {
  const orch = nodes.find((n) => n.kind === 'orch')
  if (!orch) return null
  return hostSpec(nodes, orch)
}

/** Builds a runnable agent from any host node (the orchestrator, a sub-agent or a workflow step) and what is attached to it. */
export function hostSpec(nodes: GNode[], host: GNode): AgentSpec {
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
  return build(host)
}

/** A workflow, ready to run: where it starts, every step and router with its arrows, and the step cap. */
export interface WorkflowSpec {
  startId: string
  endId: string
  maxSteps: number
  nodes: Record<string, { node: GNode; spec?: AgentSpec }>
}

export function workflowFromGraph(nodes: GNode[]): WorkflowSpec | null {
  if (!isWorkflow(nodes)) return null
  const start = nodes.find((n) => n.kind === 'user')
  const end = nodes.find((n) => n.kind === 'end')
  if (!start || !end) return null
  const out: WorkflowSpec['nodes'] = {}
  for (const n of nodes) {
    if (n.kind === 'step') out[n.id] = { node: n, spec: hostSpec(nodes, n) }
    else if (n.kind === 'router' || n.kind === 'user' || n.kind === 'end' || n.kind === 'fork' || n.kind === 'join') out[n.id] = { node: n }
  }
  return { startId: start.id, endId: end.id, maxSteps: start.maxSteps || DEFAULT_MAX_STEPS, nodes: out }
}

export const COND_LABEL: Record<FlowCond['check'], string> = {
  contains: 'contains', missing: 'does not contain', matches: 'matches', no_match: 'does not match', longer_than: 'is longer than', not_json: 'is not JSON',
}

/** Short text for an arrow, e.g. 'if it contains "APPROVED"', 'route: maths' or 'otherwise'. */
export function linkLabel(from: GNode, l: { when?: FlowCond; route?: string }): string {
  if (from.kind === 'router') return l.route ? `route: ${l.route}` : 'if no route fits'
  if (from.kind === 'fork') return 'at the same time'
  if (!l.when) return (from.next ?? []).some((x) => x.when) ? 'otherwise' : ''
  const v = l.when.check === 'not_json' ? '' : l.when.check === 'matches' || l.when.check === 'no_match' ? ` /${l.when.value}/` : l.when.check === 'longer_than' ? ` ${l.when.value} chars` : ` "${l.when.value}"`
  return `if it ${COND_LABEL[l.when.check]}${v}`
}

/** Problems that would stop a run or surprise the user. Shown on the canvas, not thrown. */
export function validate(nodes: GNode[]): string[] {
  if (isWorkflow(nodes)) return validateWorkflow(nodes)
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

function validateWorkflow(nodes: GNode[]): string[] {
  const out: string[] = []
  const ids = new Set(nodes.map((n) => n.id))
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const ends = nodes.filter((n) => n.kind === 'end')
  if (ends.length !== 1) out.push(ends.length === 0 ? 'The workflow has no End.' : 'The workflow has more than one End.')
  if (nodes.some((n) => n.kind === 'orch')) out.push('A workflow cannot also have an orchestrator. Use a step, and give it sub-agents if it should delegate.')
  // The step a node belongs to: its parent, or its parent's parent for a sub-agent's tools.
  const stepOf = (n: GNode): GNode | undefined => {
    let p = n.parent ? byId.get(n.parent) : undefined
    for (let i = 0; p && p.kind === 'agent' && i < 20; i++) p = p.parent ? byId.get(p.parent) : undefined
    return p?.kind === 'step' ? p : undefined
  }
  // A branch leads to a Join when following its arrows (not through End) reaches one.
  const reachesJoin = (from: string): boolean => {
    const seen = new Set<string>(); const q = [from]
    while (q.length) {
      const id = q.shift()!
      const n = byId.get(id)
      if (!n || seen.has(id) || n.kind === 'end') continue
      if (n.kind === 'join') return true
      seen.add(id); q.push(...(n.next ?? []).map((l) => l.to))
    }
    return false
  }
  const vars = new Set(['input', ...nodes.flatMap((n) => (n.saveAs?.trim() ? [n.saveAs.trim()] : []))])
  const start = nodes.find((n) => n.kind === 'user')
  if (!start?.next?.length) out.push('Start has no arrow to a first step. Drag from Start to a step, or add one in its panel.')
  for (const n of nodes) {
    const links = n.next ?? []
    if (links.some((l) => !ids.has(l.to))) out.push(`${n.title} has an arrow to something that no longer exists.`)
    if (n.kind === 'step' && !links.length) out.push(`${n.title} has no arrow out, so the workflow would stop there.`)
    if ((n.kind === 'step' || n.kind === 'user') && links.filter((l) => !l.when).length > 1) out.push(`${n.title} has more than one arrow without a condition; only the first is ever taken. Give the others a condition.`)
    if ((n.kind === 'step' || n.kind === 'user') && links.length > 1 && !links.some((l) => !l.when)) out.push(`${n.title} has no default arrow ("otherwise"), so the workflow stops if no condition holds.`)
    if (n.kind === 'router') {
      if (links.length < 2) out.push(`${n.title} needs at least two routes.`)
      if (links.some((l) => !l.route?.trim()) && links.filter((l) => !l.route?.trim()).length > 1) out.push(`${n.title} has more than one arrow without a route name.`)
    }
    if (n.kind === 'end' && links.length) out.push('End cannot have arrows out.')
    if (n.kind === 'hook' && !n.disabled) { const p = hookProblem(n); if (p) out.push(`${n.title} ${p}`) }
    if (n.kind === 'kb' && !(n.docs ?? []).length) out.push(`${n.title} has no documents yet.`)
    if (n.kind === 'mcp' && !(n.url ?? '').startsWith('http')) out.push(`${n.title} has no server URL.`)
    if (['skill', 'tool', 'mcp', 'kb', 'hook', 'agent'].includes(n.kind) && !stepOf(n)) out.push(`${n.title} is not attached to a step.`)
    if (n.kind === 'agent' && !n.desc.trim()) out.push(`${n.title} has no description, so its step will not know when to use it.`)
    if (n.kind === 'fork') {
      if (links.length < 2) out.push(`${n.title} needs at least two arrows out: one for each branch.`)
      if (links.some((l) => l.when)) out.push(`${n.title} runs every arrow, so its arrows cannot have conditions.`)
      else if (links.length >= 2 && !links.every((l) => reachesJoin(l.to))) out.push(`Every branch from ${n.title} must lead to a Join.`)
    }
    if (n.kind === 'join' && links.length !== 1) out.push(`${n.title} needs one arrow out.`)
    if (n.saveAs?.trim() && !VAR_NAME.test(n.saveAs.trim())) out.push(`${n.title}: "${n.saveAs}" is not a valid variable name. Use letters, digits and _.`)
    for (const v of [n.body, n.inputTemplate].flatMap((t) => [...(t ?? '').matchAll(/\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}/g)].map((m) => m[1]))) {
      if (FLOW_KINDS.includes(n.kind) && !vars.has(v)) out.push(`${n.title} uses {{${v}}}, but no step saves a variable with that name.`)
    }
  }
  // Every step should be reachable from Start, and End reachable from Start.
  if (start) {
    const seen = new Set<string>([start.id])
    const queue = [start.id]
    while (queue.length) for (const l of byId.get(queue.shift()!)?.next ?? []) if (!seen.has(l.to) && ids.has(l.to)) { seen.add(l.to); queue.push(l.to) }
    for (const n of nodes) if (n.kind !== 'end' && n.kind !== 'user' && FLOW_KINDS.includes(n.kind) && !seen.has(n.id)) out.push(`${n.title} cannot be reached from Start.`)
    if (ends[0] && !seen.has(ends[0].id) && start.next?.length) out.push('End cannot be reached from Start.')
  }
  return out
}

export interface GEdge {
  id: string
  source: string
  target: string
  kind: 'prompt' | 'task' | 'tool' | 'skill' | 'mcp' | 'kb' | 'hook' | 'flow'
  label: string
  /** both: arrows at both ends; into-host: one arrow pointing at the agent (source is the agent); forward: one arrow at the target; none: a plain line. */
  arrows: 'both' | 'into-host' | 'forward' | 'none'
}

/** The lines drawn between nodes. Most interactions are two-way, so most edges have arrows at both ends. */
export function edgesOf(nodes: GNode[]): GEdge[] {
  const out: GEdge[] = []
  const user = nodes.find((n) => n.kind === 'user')
  const orch = nodes.find((n) => n.kind === 'orch')
  if (user && orch) out.push({ id: 'e-user', source: user.id, target: orch.id, kind: 'prompt', label: 'prompt ⇄ respond', arrows: 'both' })
  const ids = new Set(nodes.map((n) => n.id))
  for (const n of nodes) for (const l of n.next ?? []) {
    if (ids.has(l.to)) out.push({ id: `f-${n.id}-${l.id}`, source: n.id, target: l.to, kind: 'flow', label: linkLabel(n, l), arrows: 'forward' })
  }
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
export function usedNodeIds(nodes: GNode[], calls: import('../providers').CallRecord[], hookSteps: string[] = [], flowPath: string[] = []): Set<string> {
  const used = new Set<string>(flowPath.filter((id) => nodes.some((n) => n.id === id)))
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
  if (isWorkflow(nodes)) return tidyWorkflow(nodes)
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

/** Workflow layout: Start on the left, then one column per arrow distance from Start; End in the last column.
 *  Nodes in the same column stack downwards, and a step's tools, skills and the like sit under it. */
function tidyWorkflow(nodes: GNode[]): GNode[] {
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const start = nodes.find((n) => n.kind === 'user')
  const end = nodes.find((n) => n.kind === 'end')
  const depth = new Map<string, number>()
  const queue = start ? [start.id] : []
  if (start) depth.set(start.id, 0)
  while (queue.length) {
    const id = queue.shift()!
    for (const l of byId.get(id)?.next ?? []) {
      if (depth.has(l.to) || !byId.has(l.to) || l.to === end?.id) continue
      depth.set(l.to, depth.get(id)! + 1); queue.push(l.to)
    }
  }
  // Push a node right of everything that leads into it (so a Join sits after its longest branch),
  // ignoring arrows that loop back.
  const first = new Map(depth)
  for (let pass = 0; pass < nodes.length; pass++) {
    let moved = false
    for (const n of nodes) for (const l of n.next ?? []) {
      const a = depth.get(n.id), b = depth.get(l.to)
      if (a === undefined || b === undefined || first.get(l.to)! < first.get(n.id)!) continue
      if (b < a + 1) { depth.set(l.to, a + 1); moved = true }
    }
    if (!moved) break
  }
  let last = Math.max(0, ...depth.values())
  for (const n of nodes) if (n.kind !== 'end' && n.kind !== 'user' && FLOW_KINDS.includes(n.kind) && !depth.has(n.id)) depth.set(n.id, ++last)
  if (end) depth.set(end.id, last + 1)
  const COL = NODE_W + 160
  const Y = 120
  const pos = new Map<string, { x: number; y: number }>()
  const cursor = new Map<number, number>()
  for (const n of nodes) {
    const d = depth.get(n.id)
    if (d === undefined) continue
    const x = 40 + d * COL
    let y = cursor.get(d) ?? Y
    pos.set(n.id, { x, y })
    y += NODE_H
    // Everything attached to the step, sub-agents' own tools included, in a column under it.
    const under: { id: string; level: number }[] = []
    const collect = (id: string, level: number) => { for (const k of nodes.filter((k) => k.parent === id)) { under.push({ id: k.id, level }); collect(k.id, level + 1) } }
    collect(n.id, 0)
    const step = NODE_H + GAP * 3
    under.forEach((k, j) => pos.set(k.id, { x: x + k.level * 60, y: y + 110 + j * step }))
    if (under.length) y += 110 + under.length * step - GAP * 3
    cursor.set(d, y + 120)
  }
  return nodes.map((n) => ({ ...n, ...(pos.get(n.id) ?? {}) }))
}
