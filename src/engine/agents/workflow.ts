// Flows: the app, not the model, decides what runs next. The simplest flow is Start → one agent node → End. Control moves along one-way arrows from
// Start, through steps (each one a full agent with its own tools, skills, knowledge, hooks and sub-agents),
// routers (one small model call that picks a route) and Parallel nodes (every branch runs at once until
// a Join combines them), to End. Loops are allowed up to a step cap. Steps can save what they pass on
// as a variable, and later instructions and input templates use it as {{name}}.
import { callModel, type CallRecord, type Message } from '../providers'
import type { WorkflowSpec } from '../setup/derive'
import type { FlowLink, GNode } from '../setup/types'
import type { LoopResult } from '../loop'
import { runAgent, type RunContext } from './build'
import { prepareHistory } from './memory'
import { evalRule } from './rules'

/** One thing that happened along the way, kept for the step list, the canvas path and the inspector. */
export interface FlowVisit { nodeId: string; name: string; kind: 'step' | 'router' | 'join'; output: string; via?: string }

export interface WorkflowResult {
  output: string
  stoppedBy: LoopResult['stoppedBy']
  limitReason?: string
  /** Node ids in the order they ran, Start first and End last when the run finished. */
  path: string[]
  visits: FlowVisit[]
  /** What to add to the conversation: your message and the final answer. */
  messages: Message[]
  /** Each agent node's own history (what it received and everything it did), by node id, including this turn when it finished. */
  memories: Record<string, Message[]>
  /** The workflow's variables at the end: input (your message) and every saveAs. */
  vars: Record<string, string>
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

/** Fills {{name}} with the workflow's variables. A name with no value yet is shown as such, so the gap is visible. */
export function fillVars(t: string, vars: Record<string, string>): string {
  return t.replace(/\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}/g, (_, k: string) => (k in vars ? vars[k] : `(${k}: no value yet)`))
}

/** Text given to a step. 'all' gives the whole workflow so far, labelled by who wrote what; 'template' fills the step's template. */
function stepInput(node: GNode, userText: string, last: string, visits: FlowVisit[], vars: Record<string, string>): string {
  const mode = node.input ?? 'last'
  if (mode === 'template') return fillVars(node.inputTemplate ?? '{{last}}', { ...vars, last })
  if (mode === 'last') return last
  const lines = [`User message:\n${userText}`, ...visits.filter((v) => v.kind === 'step').map((v) => `${v.name} wrote:\n${v.output}`)]
  return lines.join('\n\n---\n\n')
}

type Walk =
  | { at: 'end'; text: string }
  | { at: 'join'; joinId: string; text: string; lastStep?: string }
  | { at: 'stop'; stoppedBy: WorkflowResult['stoppedBy']; reason: string; text: string }

export async function runWorkflow(
  wf: WorkflowSpec, ctx: RunContext,
  opts: { userText: string; memories?: Record<string, Message[]> },
): Promise<WorkflowResult> {
  const memories: Record<string, Message[]> = { ...opts.memories }
  const start = wf.nodes[wf.startId].node
  const path = [start.id]
  const visits: FlowVisit[] = []
  const vars: Record<string, string> = { input: opts.userText }
  let count = 0
  const title = (id?: string) => (id ? wf.nodes[id]?.node.title : undefined)

  /** Follows arrows from `link` until End, or, inside a parallel branch, until a Join. */
  const walk = async (link: FlowLink | undefined, last: string, fromId: string, inBranch: boolean): Promise<Walk> => {
    let lastStep: string | undefined
    const stop = (stoppedBy: WorkflowResult['stoppedBy'], reason: string): Walk => ({ at: 'stop', stoppedBy, reason, text: last })
    while (true) {
      if (!link) return stop('error', `No arrow out of ${title(fromId) ?? 'a node'} fits, so the workflow stopped.`)
      const entry = wf.nodes[link.to]
      if (!entry) return stop('error', 'An arrow points to something that no longer exists.')
      const node = entry.node
      if (node.kind === 'join') {
        if (inBranch) return { at: 'join', joinId: node.id, text: last, lastStep }
        return stop('error', `${node.title} was reached without a Parallel node before it.`)
      }
      path.push(node.id)
      if (node.kind === 'end') return inBranch ? stop('error', `A parallel branch reached End before its Join.`) : { at: 'end', text: last }
      if (node.kind !== 'fork' && ++count > wf.maxSteps) return stop('limit', `the workflow ran ${wf.maxSteps} agent nodes and routers (the most allowed per message)`)
      const fromStart = fromId === start.id
      fromId = node.id

      const runId = `flow:${node.id}#${++flowCounter}`
      const kind = node.kind === 'router' ? 'router' : node.kind === 'fork' ? 'fork' : 'step'
      ctx.onEvent?.({ type: 'flow_start', runId, nodeId: node.id, name: node.title, kind, n: count })

      if (node.kind === 'fork') {
        // Every arrow out runs at the same time, each with the same text, until it reaches a Join.
        const links = node.next ?? []
        const ends = await Promise.all(links.map((l) => walk(l, last, node.id, true)))
        const bad = ends.find((e) => e.at === 'stop')
        if (bad && bad.at === 'stop') { ctx.onEvent?.({ type: 'flow_end', runId, ok: false, result: bad.reason }); return bad }
        const joins = [...new Set(ends.map((e) => (e.at === 'join' ? e.joinId : '')))]
        if (joins.length !== 1 || !joins[0]) { ctx.onEvent?.({ type: 'flow_end', runId, ok: false, result: 'The branches end at different places.' }); return stop('error', `The branches from ${node.title} must all end at the same Join.`) }
        ctx.onEvent?.({ type: 'flow_end', runId, ok: true, result: `Ran ${links.length} branches at the same time → ${title(joins[0])}` })
        const join = wf.nodes[joins[0]].node
        path.push(join.id)
        const combined = ends.map((e, i) => `${(e.at === 'join' && e.lastStep) || `Branch ${i + 1}`} wrote:\n${e.text}`).join('\n\n---\n\n')
        const jr = `flow:${join.id}#${++flowCounter}`
        ctx.onEvent?.({ type: 'flow_start', runId: jr, nodeId: join.id, name: join.title, kind: 'join', n: count })
        if (join.saveAs?.trim()) vars[join.saveAs.trim()] = combined
        link = pickLink(join, combined)
        visits.push({ nodeId: join.id, name: join.title, kind: 'join', output: combined })
        ctx.onEvent?.({ type: 'flow_end', runId: jr, ok: !!link, result: `Combined ${ends.length} branches${join.saveAs?.trim() ? ` and saved them as {{${join.saveAs.trim()}}}` : ''}${link ? ` → ${title(link.to)}` : ''}` })
        last = combined
        fromId = join.id
        continue
      }

      if (node.kind === 'router') {
        const call: CallRecord = await callModel(ctx.conn, {
          model: ctx.model, system: routerSystem({ ...node, body: fillVars(node.body ?? '', { ...vars, last }) }), settings: ctx.settings,
          messages: [{ role: 'user', parts: text(last) }],
        }, { fetchImpl: ctx.fetchImpl, signal: ctx.signal })
        call.meta = { agentId: node.id, agentName: `${node.title} (router)`, runId, historyLen: 0, purpose: 'route' }
        ctx.onCall(call)
        if (call.error) {
          ctx.onEvent?.({ type: 'flow_end', runId, ok: false, result: call.error.message })
          return stop('error', `${node.title} failed: ${call.error.message}`)
        }
        const reply = call.response?.parts.flatMap((p) => (p.type === 'text' ? [p.text] : [])).join('') ?? ''
        link = readRoute(node, reply)
        visits.push({ nodeId: node.id, name: node.title, kind: 'router', output: reply.trim(), via: link?.route })
        ctx.onEvent?.({ type: 'flow_end', runId, ok: !!link, result: link ? `Chose ${link.route ? `"${link.route}"` : 'the default route'} → ${title(link.to)}` : `No route matches "${reply.trim()}"` })
        continue
      }

      // A step: a full agent run (with its own sub-agents, if it has any), nested under this step in the live view.
      const base = entry.spec!
      const spec = /\{\{/.test(base.instructions) ? { ...base, instructions: fillVars(base.instructions, { ...vars, last }) } : base
      const input = stepInput(node, opts.userText, last, visits, vars)
      // Its memory: the node's own earlier exchanges, trimmed by its memory setting.
      const own = memories[node.id] ?? []
      const prep = await prepareHistory(own, base.memory, ctx)
      if (prep.summaryCall) {
        prep.summaryCall.meta = { agentId: node.id, agentName: node.title, runId: `${node.id}#memory`, historyLen: 0, purpose: 'memory_summary' }
        ctx.onCall(prep.summaryCall)
      }
      if (prep.note) ctx.onEvent?.({ type: 'memory', agent: node.title, note: prep.note })
      // Straight from Start with your message unchanged: the inspector calls it "Your message".
      const fromYou = fromStart && input === opts.userText
      const r = await runAgent(spec, ctx, { history: prep.messages, userText: input, memoryNote: prep.note, parent: { runId, toolCallId: fromYou ? 'step:user' : 'step' } })
      if (r.stoppedBy === 'done') memories[node.id] = [...own, ...r.messages.slice(prep.messages.length)]
      if (r.stoppedBy !== 'done') {
        const why = r.stoppedBy === 'limit' ? (r.limitReason ?? 'a limit was reached') : (r.calls.at(-1)?.error?.message ?? 'it failed')
        ctx.onEvent?.({ type: 'flow_end', runId, ok: false, result: why })
        return r.stoppedBy === 'limit' ? stop('limit', `${node.title} stopped because ${why}`) : stop('error', `${node.title} failed: ${why}`)
      }
      const passOn = (node.passOn ?? 'output') === 'input' ? last : r.output
      const saved = node.saveAs?.trim()
      if (saved) vars[saved] = passOn
      link = pickLink(node, r.output)
      visits.push({ nodeId: node.id, name: node.title, kind: 'step', output: r.output })
      lastStep = node.title
      const to = title(link?.to)
      ctx.onEvent?.({ type: 'flow_end', runId, ok: true, result: `${r.output}${saved ? `\n\nSaved as {{${saved}}}` : ''}${to ? `\n\n→ ${to}${link?.when ? ' (condition held)' : ''}` : ''}` })
      last = passOn
    }
  }

  const w = await walk(pickLink(start, opts.userText), opts.userText, start.id, false)
  const output = w.text
  const stoppedBy = w.at === 'stop' ? w.stoppedBy : 'done'
  return {
    output, stoppedBy, limitReason: w.at === 'stop' ? w.reason : undefined, path, visits, vars,
    memories: stoppedBy === 'done' ? memories : { ...opts.memories },
    messages: stoppedBy === 'done' ? [{ role: 'user', parts: text(opts.userText) }, { role: 'assistant', parts: text(output) }] : [],
  }
}
