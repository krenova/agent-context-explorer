// Every architecture is a flow: Start → agent nodes (and routers, parallel branches) → End.
// Older setups had a separate "orchestrator" kind. This turns them into the same shape:
// the orchestrator becomes an agent node with arrows from Start and to End, and keeps its id,
// sub-agents, tools and memory. It is safe to run on a graph that is already converted.
import type { Message } from '../providers'
import { DEFAULT_LIMITS, DEFAULT_MEMORY, type GNode } from './types'

const SLOT = 104

/** Converts an old orchestrator setup (and old agent-node settings) to the current form. */
export function unify(input: GNode[]): GNode[] {
  let nodes = input.map((n) => ({ ...n }))
  let user = nodes.find((n) => n.kind === 'user')
  if (!user) {
    user = { id: 'user', kind: 'user', title: 'You', desc: 'Your message starts the flow.', x: 40, y: 120 }
    nodes = [user, ...nodes]
  }
  for (const n of nodes) {
    if ((n.kind as string) === 'orch') {
      n.kind = 'step'
      n.input ??= 'last'
      n.passOn ??= 'output'
    }
    if (n.kind === 'step') {
      // "Earlier turns: only this turn" is now the memory choice "Nothing: only this message".
      if (n.sees === 'turn') n.memory = { ...DEFAULT_MEMORY, ...n.memory, strategy: 'none' }
      delete n.sees
      n.memory = { ...DEFAULT_MEMORY, ...n.memory }
      n.limits = { ...DEFAULT_LIMITS, ...n.limits }
    }
  }
  let end = nodes.find((n) => n.kind === 'end')
  if (!end) {
    // End goes under Start: the answer comes back to you.
    const spot = { x: user.x, y: user.y + 160 }
    while (nodes.some((o) => Math.abs(o.x - spot.x) < 200 && Math.abs(o.y - spot.y) < SLOT)) spot.y += SLOT
    end = { id: 'END', kind: 'end', title: 'End', desc: 'The answer you see.', ...spot }
    nodes.push(end)
  }
  // One agent node and no arrows yet (an old orchestrator setup): Start → it → End.
  const steps = nodes.filter((n) => n.kind === 'step')
  if (steps.length === 1 && !nodes.some((n) => n.next?.length)) {
    user.next = [{ id: 'L1', to: steps[0].id }]
    steps[0].next = [{ id: 'L1', to: end.id }]
  }
  return nodes
}

/** Opens an older session: its setup is converted, and the orchestrator's history becomes that agent node's memory. */
export function migrateSession<T extends { setup: GNode[]; history: Message[]; memories?: Record<string, Message[]> }>(s: T): T & { memories: Record<string, Message[]> } {
  const old = s.setup.find((n) => (n.kind as string) === 'orch')
  const memories = s.memories ?? (old && s.history.length ? { [old.id]: s.history } : {})
  return { ...s, setup: unify(s.setup), memories }
}
