import { Handle, Position, type Node, type NodeProps } from '@xyflow/react'
import { FLOW_KINDS, type GNode } from '../../engine/setup/types'
import { PartDot, type PartId } from '../../shared/parts'

export interface ArchNodeData extends Record<string, unknown> {
  node: GNode
  used: boolean
  /** A turn is selected and this node did not take part in it. */
  dim: boolean
  /** Workflows: the node is part of a workflow (arrows can be drawn from it). */
  flow?: boolean
  /** Workflows: when this node ran in the selected turn (1 = first), e.g. [2, 4] in a loop. */
  order?: number[]
}
export type ArchFlowNode = Node<ArchNodeData, 'arch'>

const HOOK_TYPE: Record<string, string> = { llm: 'LLM judge', rule: 'Rule', code: 'JavaScript' }
const HOOK_WHEN: Record<string, string> = { turn_start: 'on each message', tool_call: 'before tool calls', tool_result: 'after tool results', output: 'on the answer' }
const KIND_LABEL: Record<string, string> = { user: 'User', orch: 'Orchestrator', agent: 'Sub-agent', skill: 'Skill', tool: 'Tool', mcp: 'MCP server', kb: 'Knowledge base', hook: 'Hook', step: 'Agent node', router: 'Router', end: 'End', fork: 'Parallel', join: 'Join' }

function sub(n: GNode): string {
  if (n.kind === 'mcp') { try { return new URL(n.url ?? '').host } catch { return n.url || 'no URL yet' } }
  if (n.kind === 'tool') return n.builtin ?? ''
  if (n.kind === 'kb') return `${n.kbMode === 'inject' ? 'injected every turn' : 'searched as a tool'} · ${n.docs?.length ?? 0} doc${n.docs?.length === 1 ? '' : 's'}`
  if (n.kind === 'router') return `${(n.next ?? []).filter((l) => l.route).length} routes · the model picks one`
  if (n.kind === 'step') return `${n.input === 'all' ? 'gets the whole workflow' : n.input === 'template' ? 'gets a template' : 'gets the previous text'}${n.passOn === 'input' ? ' · passes it on (checks only)' : ''}${n.saveAs?.trim() ? ` · saves {{${n.saveAs.trim()}}}` : ''}`
  if (n.kind === 'fork') return `${(n.next ?? []).length} branches at the same time`
  if (n.kind === 'join') return `waits for every branch${n.saveAs?.trim() ? ` · saves {{${n.saveAs.trim()}}}` : ''}`
  if (n.kind === 'hook') return `${n.disabled ? 'off · ' : ''}${HOOK_TYPE[n.hookType ?? 'llm']} · ${HOOK_WHEN[n.hookEvent ?? 'output']} · ${n.onFail ?? 'retry'}`
  return n.desc
}

/** A short line of settings that differ from the defaults, shown under the name of an agent. */
function badges(n: GNode): string {
  if (n.kind !== 'orch' && n.kind !== 'agent') return ''
  const m = n.memory, l = n.limits, out: string[] = []
  if (n.kind === 'agent' && m?.betweenTasks === 'remember_last') out.push(`remembers ${m.rememberTasks} tasks`)
  if (m && m.strategy !== 'all') out.push(m.strategy === 'last_n' ? `last ${m.turns} turns` : m.strategy === 'summarise' ? 'summarises' : `≤${m.tokens} tok memory`)
  if (l && l.maxApiCalls !== 8) out.push(`≤${l.maxApiCalls} calls`)
  if (l?.maxToolCalls) out.push(`≤${l.maxToolCalls} tool calls`)
  if (l?.maxTokens) out.push(`≤${l.maxTokens} tok`)
  return out.join(' · ')
}

const KIND_PART: Partial<Record<GNode['kind'], PartId>> = { agent: 'agents', skill: 'skills', tool: 'tools', mcp: 'mcp', kb: 'knowledge', hook: 'hooks' }

const SIDES = [[Position.Top, 't'], [Position.Bottom, 'b'], [Position.Left, 'l'], [Position.Right, 'r']] as const

export function ArchNode({ data, selected }: NodeProps<ArchFlowNode>) {
  const { node: n, used, dim, flow, order } = data
  const big = n.kind === 'orch' || n.kind === 'agent' || n.kind === 'step'
  const label = n.kind === 'user' && flow ? 'Start' : KIND_LABEL[n.kind]
  return (
    <div
      className={`group relative w-[200px] rounded-xl border px-3 py-2 shadow-sm transition-opacity ${
        big ? 'border-zinc-900 bg-zinc-900 text-white dark:border-zinc-200 dark:bg-zinc-100 dark:text-zinc-900'
          : 'border-zinc-300 bg-white text-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100'} ${
        n.kind === 'skill' || n.kind === 'hook' || n.kind === 'router' ? 'border-dashed' : ''} ${n.kind === 'fork' || n.kind === 'join' ? 'border-x-4 border-x-zinc-500' : ''} ${n.kind === 'end' || (n.kind === 'user' && flow) ? 'rounded-3xl' : ''} ${selected ? 'ring-2 ring-indigo-500 ring-offset-2 ring-offset-transparent' : ''} ${dim ? 'opacity-40' : ''}`}
    >
      {SIDES.map(([pos, id]) => (
        <Handle key={id} id={id} type="source" position={pos} isConnectable={!!flow && (n.kind === 'user' || FLOW_KINDS.includes(n.kind))}
          className={flow && (n.kind === 'user' || FLOW_KINDS.includes(n.kind)) ? '!h-2.5 !w-2.5 !border-2 !border-white !bg-zinc-400 opacity-0 transition-opacity group-hover:opacity-100 dark:!border-zinc-900' : '!h-1.5 !w-1.5 !border-0 !bg-transparent'} />
      ))}
      {!!order?.length && (
        <div className="absolute -top-3 -left-3 flex gap-1" title="When this ran in the selected turn">
          {order.map((k) => <span key={k} className="grid h-6 min-w-6 place-items-center rounded-full bg-indigo-600 px-1 text-[11px] font-bold text-white shadow">{k}</span>)}
        </div>
      )}
      <div className="flex items-center justify-between gap-2">
        <span className={`flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[.1em] ${big ? 'text-zinc-400 dark:text-zinc-500' : 'text-zinc-500'}`}>
          {KIND_PART[n.kind] && <PartDot part={KIND_PART[n.kind]!} className="h-1.5 w-1.5" />}{label}
        </span>
        {used && <span className="h-2 w-2 rounded-full bg-indigo-500" title="Used in the selected turn" />}
      </div>
      <div className="truncate text-sm font-semibold">{n.title}</div>
      <div className={`truncate text-[11px] ${big ? 'text-zinc-400 dark:text-zinc-500' : 'text-zinc-500'}`}>{sub(n)}</div>
      {badges(n) && <div className="truncate text-[10px] text-indigo-300 dark:text-indigo-600">{badges(n)}</div>}
    </div>
  )
}
