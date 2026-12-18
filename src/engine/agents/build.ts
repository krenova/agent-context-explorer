// Builds runnable agents from an AgentSpec. A sub-agent becomes a tool on its parent: the parent
// calls it with a task, it runs its own loop, and only its final answer comes back.
import { runLoop, type LoopResult, type LoopTool, type ToolContext } from '../loop'
import type { CallMeta, CallRecord, Connection, Message, ModelSettings } from '../providers'
import { McpClient } from '../mcp/client'
import type { AgentSpec, HookSpec, KbSpec, McpSpec, SkillSpec } from '../setup/types'
import { BUILTIN_TOOLS } from '../tools/registry'
import type { LiveEvent } from '../tracing/live'
import { judge } from './hooks'
import { formatPassages, search } from './knowledge'

export interface McpEntry { client: McpClient; tools: { name: string; description?: string; inputSchema: Record<string, unknown> }[] }

/** MCP connections kept for the whole conversation, keyed by URL. */
export type McpPool = Map<string, Promise<McpEntry>>

/** What each sub-agent remembers from earlier tasks: one entry per task, kept for the whole conversation. */
export type TaskMemory = Map<string, Message[][]>

export interface RunContext {
  conn: Connection
  model: string
  settings?: ModelSettings
  signal?: AbortSignal
  fetchImpl?: typeof fetch
  mcpPool: McpPool
  taskMemory: TaskMemory
  /** Collects every API call of the turn, across all nested runs, in order. */
  onCall: (rec: CallRecord) => void
  warnings: string[]
  /** Live progress for the UI (and streaming). */
  onEvent?: (e: LiveEvent) => void
  /** Replaces McpClient in tests. */
  mcpFactory?: (url: string) => McpClient
}

/** How many times a failed answer is sent back to the agent after a hook rejects it. */
export const MAX_HOOK_RETRIES = 2

let runCounter = 0

export function systemFor(spec: AgentSpec): string {
  const parts = [spec.instructions.trim()]
  if (spec.skills.length) {
    parts.push(
      'Skills you can load (call load_skill with the name, then follow what it says):\n' +
      spec.skills.map((s) => `- ${s.name}: ${s.description}`).join('\n'),
    )
  }
  if (spec.formatting) parts.push(spec.formatting)
  return parts.filter(Boolean).join('\n\n')
}

const BUILTIN_LABELS: Record<string, string> = { calculator: 'Calculator', get_current_time: 'Clock' }

function loadSkillTool(skills: SkillSpec[]): LoopTool {
  return {
    kind: 'skill',
    name: 'load_skill',
    description: 'Load the full instructions of a skill by name.',
    parameters: { type: 'object', properties: { name: { type: 'string', enum: skills.map((s) => s.name) } }, required: ['name'] },
    async run(args) {
      const skill = skills.find((s) => s.name === args.name)
      if (!skill) throw new Error(`No skill called "${String(args.name)}". Available: ${skills.map((s) => s.name).join(', ')}`)
      return skill.body
    },
  }
}

function kbTool(kb: KbSpec): LoopTool {
  return {
    kind: 'kb', label: kb.name,
    name: `search_${kb.name}`,
    description: `Search the knowledge base "${kb.name}" and return the most relevant passages.`,
    parameters: { type: 'object', properties: { query: { type: 'string', description: 'What to look for.' } }, required: ['query'] },
    async run(args) { return formatPassages(search(kb.docs, String(args.query ?? ''), kb.topK)) },
  }
}

async function mcpTools(spec: McpSpec, ctx: RunContext): Promise<LoopTool[]> {
  if (!spec.url) { ctx.warnings.push(`MCP server "${spec.name}" has no URL.`); return [] }
  let entry = ctx.mcpPool.get(spec.url)
  if (!entry) {
    entry = (async () => {
      const client = ctx.mcpFactory ? ctx.mcpFactory(spec.url) : new McpClient(spec.url)
      await client.connect()
      return { client, tools: await client.listTools() }
    })()
    ctx.mcpPool.set(spec.url, entry)
  }
  try {
    const { client, tools } = await entry
    return tools
      .filter((t) => !spec.allow.length || spec.allow.includes(t.name))
      .map((t) => ({
        name: `${spec.name}__${t.name}`.slice(0, 64),
        kind: 'mcp' as const, label: `${t.name} (${spec.name})`,
        description: t.description ?? t.name,
        parameters: t.inputSchema,
        retries: spec.retries,
        async run(args) {
          const r = await client.callTool(t.name, args)
          if (r.isError) throw new Error(r.text)
          return r.text
        },
      }))
  } catch (e) {
    ctx.mcpPool.delete(spec.url)
    ctx.warnings.push(`Could not use MCP server "${spec.name}": ${(e as Error).message}`)
    return []
  }
}

function judgeMeta(spec: AgentSpec, hook: HookSpec, parentRunId: string): Omit<CallMeta, 'historyLen'> {
  return {
    agentId: spec.id, agentName: `${spec.name} · hook: ${hook.name}`, runId: `${parentRunId}:${hook.id}#${++runCounter}`,
    parentRunId, purpose: 'hook_judge', hookId: hook.id,
  }
}

/** Runs one hook's judge, records its API call, and says whether the content passed. */
async function runHook(spec: AgentSpec, hook: HookSpec, content: string, parentRunId: string, ctx: RunContext) {
  ctx.onEvent?.({ type: 'hook_start', runId: parentRunId, hookId: hook.id, name: hook.name, on: hook.event })
  const v = await judge(hook, content, ctx)
  ctx.onEvent?.({ type: 'hook_end', runId: parentRunId, hookId: hook.id, pass: v.pass, reason: v.reason, onFail: hook.onFail })
  v.call.meta = { ...judgeMeta(spec, hook, parentRunId), historyLen: 0 }
  ctx.onCall(v.call)
  if (!v.pass && hook.onFail === 'warn') ctx.warnings.push(`Hook "${hook.name}" flagged ${spec.name}: ${v.reason}`)
  return v
}

/** Puts the agent's tool-call hooks in front of its tools: the judge sees the call first and can stop it. */
function guardTools(spec: AgentSpec, tools: LoopTool[], ctx: RunContext): LoopTool[] {
  const hooks = spec.hooks.filter((h) => h.event === 'tool_call' && h.question.trim())
  if (!hooks.length) return tools
  return tools.map((t) => (t.name === 'load_skill' ? t : {
    ...t,
    async run(args: Record<string, unknown>, tctx?: ToolContext) {
      for (const h of hooks) {
        const v = await runHook(spec, h, `Tool: ${t.name}\nArguments: ${JSON.stringify(args)}`, tctx?.runId ?? '', ctx)
        if (!v.pass && h.onFail !== 'warn') throw new Error(`Blocked by hook "${h.name}": ${v.reason}`)
      }
      return t.run(args, tctx)
    },
  }))
}

async function toolsFor(spec: AgentSpec, ctx: RunContext): Promise<LoopTool[]> {
  const tools: LoopTool[] = []
  for (const name of spec.builtins) {
    const t = BUILTIN_TOOLS[name]
    if (t) tools.push({ ...t, retries: spec.toolRetries[name] ?? t.retries, kind: 'builtin', label: BUILTIN_LABELS[name] ?? name })
    else ctx.warnings.push(`Unknown built-in tool "${name}" on ${spec.name}.`)
  }
  if (spec.skills.length) tools.push(loadSkillTool(spec.skills))
  for (const m of spec.mcp) tools.push(...(await mcpTools(m, ctx)))
  for (const kb of spec.kbs.filter((k) => k.mode === 'tool')) tools.push(kbTool(kb))
  for (const sub of spec.subagents) tools.push(delegationTool(sub, ctx))
  return guardTools(spec, tools, ctx)
}

function delegationTool(sub: AgentSpec, ctx: RunContext): LoopTool {
  return {
    kind: 'delegate', label: sub.name,
    name: sub.toolName,
    description: sub.description,
    parameters: { type: 'object', properties: { task: { type: 'string', description: 'What you want this agent to do, with all the context it needs.' } }, required: ['task'] },
    async run(args, tctx) {
      const remember = sub.memory.betweenTasks === 'remember_last'
      const earlier = remember ? (ctx.taskMemory.get(sub.id) ?? []).slice(-Math.max(1, sub.memory.rememberTasks)) : []
      const history = earlier.flat()
      const r = await runAgent(sub, ctx, {
        history, userText: String(args.task ?? ''), parent: tctx,
        memoryNote: remember ? `Memory (remembers the last ${sub.memory.rememberTasks} tasks): ${earlier.length} earlier ${earlier.length === 1 ? 'task' : 'tasks'} in history` : undefined,
      })
      if (remember && r.stoppedBy === 'done') ctx.taskMemory.set(sub.id, [...(ctx.taskMemory.get(sub.id) ?? []), r.messages.slice(history.length)])
      if (r.stoppedBy === 'error') throw new Error(`${sub.name} failed: ${r.calls.at(-1)?.error?.message ?? 'unknown error'}`)
      if (r.stoppedBy === 'limit') throw new Error(`${sub.name} stopped because ${r.limitReason ?? 'a limit was reached'}.`)
      return r.output || '(no answer)'
    },
  }
}

export async function runAgent(
  spec: AgentSpec, ctx: RunContext,
  opts: { history: Message[]; userText: string; parent?: { runId: string; toolCallId: string }; memoryNote?: string },
): Promise<LoopResult> {
  const tools = await toolsFor(spec, ctx)
  const runId = `${spec.id}#${++runCounter}`
  const meta: Omit<CallMeta, 'historyLen'> = {
    agentId: spec.id, agentName: spec.name, runId,
    parentRunId: opts.parent?.runId, parentToolCallId: opts.parent?.toolCallId, memoryNote: opts.memoryNote,
  }
  // Knowledge bases in "inject" mode: the best passages for this message ride along with it.
  const userExtras = spec.kbs.filter((k) => k.mode === 'inject').flatMap((k) => {
    const found = search(k.docs, opts.userText, k.topK)
    return found.length ? [`<knowledge name="${k.name}">\n${formatPassages(found)}\n</knowledge>`] : []
  })
  const base = {
    conn: ctx.conn, model: ctx.model, settings: ctx.settings, signal: ctx.signal, fetchImpl: ctx.fetchImpl,
    system: systemFor(spec), tools, onCall: ctx.onCall, onEvent: ctx.onEvent,
    limits: { maxApiCalls: spec.limits.maxApiCalls || 8, maxToolCalls: spec.limits.maxToolCalls, maxTokens: spec.limits.maxTokens },
  }
  let result = await runLoop({ ...base, history: opts.history, userText: opts.userText, userExtras, meta })

  const hooks = spec.hooks.filter((h) => h.event === 'output' && h.question.trim())
  for (let attempt = 0; hooks.length && result.stoppedBy === 'done'; attempt++) {
    let failed: { hook: HookSpec; reason: string } | null = null
    for (const h of hooks) {
      const v = await runHook(spec, h, result.output, runId, ctx)
      if (!v.pass && h.onFail !== 'warn') { failed = { hook: h, reason: v.reason }; break }
    }
    if (!failed) break
    if (failed.hook.onFail === 'block' || attempt >= MAX_HOOK_RETRIES) {
      ctx.warnings.push(`Hook "${failed.hook.name}" stopped ${spec.name}'s answer: ${failed.reason}`)
      return { ...result, output: `Blocked by hook "${failed.hook.name}": ${failed.reason}` }
    }
    const again = await runLoop({
      ...base, history: result.messages,
      userText: `A reviewer rejected your answer: ${failed.reason} Please correct it and answer again.`,
      meta: { ...meta, memoryNote: undefined, note: `Validation retry: ${failed.hook.name}` },
    })
    result = { ...again, calls: [...result.calls, ...again.calls] }
  }
  return result
}
