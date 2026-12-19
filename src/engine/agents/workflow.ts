// Workflows: the app, not the model, decides what runs next. Control moves along one-way arrows from
// Start, through steps (each one a full agent with its own tools, skills, knowledge and hooks) and
// routers (one small model call that picks a route), to End. Loops are allowed up to a step cap.
import { callModel, type CallRecord, type Message } from '../providers'
import type { WorkflowSpec } from '../setup/derive'
import type { FlowLink, GNode } from '../setup/types'
import type { LoopResult } from '../loop'
import { runAgent, type RunContext } from './build'
import { evalRule } from './rules'

/** One thing that happened along the way, kept for the step list, the canvas path and the inspector. */
export interface FlowVisit { nodeId: string; name: string; kind: 'step' | 'router'; output: string; via?: string }

export interface WorkflowResult {
  output: string
  stoppedBy: LoopResult['stoppedBy']
  limitReason?: string
  /** Node ids in the order they ran, Start first and End last when the run finished. */
  path: string[]
  visits: FlowVisit[]
  /** What to add to the conversation history: your message and the final answer. */
  messages: Message[]
}

let flowCounter = 0

const text = (s: string) => [{ type: 'text' as const, text: s }]

/** True when the arrow's condition holds for the text. An arrow without one always holds. */
export function linkHolds(l: FlowLink, out: string, agent = ''): boolean {
  if (!l.when) return true
  try {
    // A rule "fails" exactly when its condition is met, so the arrow holds when the rule fails.
    return !evalRule({ check: l.when.check, value: l.when.value, caseSensitive: l.when.caseSensitive }, { event: 'output', agent, text: out }).pass
  } catch { return false }
}

/** The arrow to follow from a step or Start: the first arrow with a condition that holds, else the first without one. */
export function pickLink(node: GNode, out: string): FlowLink | undefined {
  const links = node.next ?? []
  return links.find((l) => l.when && linkHolds(l, out, node.title)) ?? links.find((l) => !l.when)
}

const ROUTER_RULES = 'You are a router inside an application. Read the message and choose the one route that fits it best. Reply with the route name only, nothing else.'

export function routerSystem(node: GNode): string {
  const routes = (node.next ?? []).filter((l) => l.route?.trim())
  return [node.body?.trim(), ROUTER_RULES, 'Routes:\n' + routes.map((l) => `- ${l.route}${l.routeDesc ? `: ${l.routeDesc}` : ''}`).join('\n')].filter(Boolean).join('\n\n')
}

/** Reads the router's reply: the first route name it mentions. */
export function readRoute(node: GNode, reply: string): FlowLink | undefined {
  const links = node.next ?? []
  const r = reply.trim().toLowerCase()
  const named = links.filter((l) => l.route?.trim())
  return named.find((l) => r === l.route!.trim().toLowerCase())
    ?? named.find((l) => r.includes(l.route!.trim().toLowerCase()))
    ?? links.find((l) => !l.route?.trim())
}

/** Text given to a step. With 'all' it sees the whole workflow so far, labelled by who wrote what. */
function stepInput(node: GNode, userText: string, last: string, visits: FlowVisit[]): string {
  if ((node.input ?? 'last') === 'last') return last
  const lines = [`User message:\n${userText}`, ...visits.filter((v) => v.kind === 'step').map((v) => `${v.name} wrote:\n${v.output}`)]
  return lines.join('\n\n---\n\n')
}

export async function runWorkflow(
  wf: WorkflowSpec, ctx: RunContext,
  opts: { userText: string; history: Message[] },
): Promise<WorkflowResult> {
  const start = wf.nodes[wf.startId].node
  const path = [start.id]
  const visits: FlowVisit[] = []
  let last = opts.userText
  let link = pickLink(start, last)
  let count = 0
  const done = (output: string, stoppedBy: WorkflowResult['stoppedBy'], limitReason?: string): WorkflowResult => ({
    output, stoppedBy, limitReason, path, visits,
    messages: stoppedBy === 'done' ? [{ role: 'user', parts: text(opts.userText) }, { role: 'assistant', parts: text(output) }] : [],
  })

  while (true) {
    if (!link) {
      const at = wf.nodes[path.at(-1)!]?.node
      return done(last, 'error', `No arrow out of ${at?.title ?? 'a step'} fits, so the workflow stopped.`)
    }
    const entry = wf.nodes[link.to]
    if (!entry) return done(last, 'error', 'An arrow points to something that no longer exists.')
    const node = entry.node
    path.push(node.id)
    if (node.kind === 'end') return done(last, 'done')
    if (++count > wf.maxSteps) return done(last, 'limit', `the workflow ran ${wf.maxSteps} steps (the most allowed per message)`)

    const runId = `flow:${node.id}#${++flowCounter}`
    ctx.onEvent?.({ type: 'flow_start', runId, nodeId: node.id, name: node.title, kind: node.kind === 'router' ? 'router' : 'step', n: count })

    if (node.kind === 'router') {
      const call: CallRecord = await callModel(ctx.conn, {
        model: ctx.model, system: routerSystem(node), settings: ctx.settings,
        messages: [{ role: 'user', parts: text(last) }],
      }, { fetchImpl: ctx.fetchImpl, signal: ctx.signal })
      call.meta = { agentId: node.id, agentName: `${node.title} (router)`, runId, historyLen: 0, purpose: 'route' }
      ctx.onCall(call)
      if (call.error) {
        ctx.onEvent?.({ type: 'flow_end', runId, ok: false, result: call.error.message })
        return done(last, 'error', `${node.title} failed: ${call.error.message}`)
      }
      const reply = call.response?.parts.flatMap((p) => (p.type === 'text' ? [p.text] : [])).join('') ?? ''
      link = readRoute(node, reply)
      const to = link ? wf.nodes[link.to]?.node.title : undefined
      visits.push({ nodeId: node.id, name: node.title, kind: 'router', output: reply.trim(), via: link?.route })
      ctx.onEvent?.({ type: 'flow_end', runId, ok: !!link, result: link ? `Chose ${link.route ? `"${link.route}"` : 'the default route'} → ${to}` : `No route matches "${reply.trim()}"` })
      continue
    }

    // A step: a full agent run, nested under this step in the live view.
    const spec = entry.spec!
    const input = stepInput(node, opts.userText, last, visits)
    const history = (node.sees ?? 'conversation') === 'conversation' ? opts.history : []
    const r = await runAgent(spec, ctx, { history, userText: input, parent: { runId, toolCallId: 'step' } })
    if (r.stoppedBy !== 'done') {
      const why = r.stoppedBy === 'limit' ? (r.limitReason ?? 'a limit was reached') : (r.calls.at(-1)?.error?.message ?? 'it failed')
      ctx.onEvent?.({ type: 'flow_end', runId, ok: false, result: why })
      return r.stoppedBy === 'limit' ? done(last, 'limit', `${node.title} stopped because ${why}`) : done(last, 'error', `${node.title} failed: ${why}`)
    }
    const passOn = (node.passOn ?? 'output') === 'input' ? last : r.output
    link = pickLink(node, r.output)
    visits.push({ nodeId: node.id, name: node.title, kind: 'step', output: r.output })
    const to = link ? wf.nodes[link.to]?.node.title : undefined
    ctx.onEvent?.({ type: 'flow_end', runId, ok: true, result: `${r.output}${to ? `\n\n→ ${to}${link?.when ? ' (condition held)' : ''}` : ''}` })
    last = passOn
  }
}
