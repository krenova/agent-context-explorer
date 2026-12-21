import { hostSpec } from '../setup/derive'
import type { GNode } from '../setup/types'
import { unify } from '../setup/unify'

/** The first agent node of a graph, built as a runnable agent (for tests that run one agent directly). */
export function specFromGraph(nodes: GNode[]) {
  const g = unify(nodes)
  const n = g.find((x) => x.kind === 'step')
  return n ? hostSpec(g, n) : null
}
