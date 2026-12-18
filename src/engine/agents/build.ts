// Builds runnable agents from an AgentSpec. A sub-agent becomes a tool on its parent: the parent
// calls it with a task, it runs its own loop with fresh history, and only its final answer comes back.
import { runLoop, type LoopResult, type LoopTool } from '../loop'
import type { CallRecord, Connection, Message, ModelSettings } from '../providers'
import { McpClient } from '../mcp/client'
import type { AgentSpec, McpSpec, SkillSpec } from '../setup/types'
import { BUILTIN_TOOLS } from '../tools/registry'

export interface McpEntry { client: McpClient; tools: { name: string; description?: string; inputSchema: Record<string, unknown> }[] }

/** MCP connections kept for the whole conversation, keyed by URL. */
export type McpPool = Map<string, Promise<McpEntry>>

export interface RunContext {
  conn: Connection
  model: string
  settings?: ModelSettings
  signal?: AbortSignal
  fetchImpl?: typeof fetch
  mcpPool: McpPool
  /** Collects every API call of the turn, across all nested runs, in order. */
  onCall: (rec: CallRecord) => void
  warnings: string[]
  maxApiCalls?: number
  /** Replaces McpClient in tests. */
  mcpFactory?: (url: string) => McpClient
}

let runCounter = 0

export function systemFor(spec: AgentSpec): string {
  const parts = [spec.instructions.trim()]
  if (spec.skills.length) {
    parts.push(
      'Skills you can load (call load_skill with the name, then follow what it says):\n' +
      spec.skills.map((s) => `- ${s.name}: ${s.description}`).join('\n'),
    )
  }
  return parts.filter(Boolean).join('\n\n')
}

function loadSkillTool(skills: SkillSpec[]): LoopTool {
  return {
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
        description: t.description ?? t.name,
        parameters: t.inputSchema,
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

async function toolsFor(spec: AgentSpec, ctx: RunContext): Promise<LoopTool[]> {
  const tools: LoopTool[] = []
  for (const name of spec.builtins) {
    const t = BUILTIN_TOOLS[name]
    if (t) tools.push(t)
    else ctx.warnings.push(`Unknown built-in tool "${name}" on ${spec.name}.`)
  }
  if (spec.skills.length) tools.push(loadSkillTool(spec.skills))
  for (const m of spec.mcp) tools.push(...(await mcpTools(m, ctx)))
  for (const sub of spec.subagents) tools.push(delegationTool(sub, ctx))
  return tools
}

function delegationTool(sub: AgentSpec, ctx: RunContext): LoopTool {
  return {
    name: sub.toolName,
    description: sub.description,
    parameters: { type: 'object', properties: { task: { type: 'string', description: 'What you want this agent to do, with all the context it needs.' } }, required: ['task'] },
    async run(args, tctx) {
      const r = await runAgent(sub, ctx, { history: [], userText: String(args.task ?? ''), parent: tctx })
      if (r.stoppedBy === 'error') throw new Error(`${sub.name} failed: ${r.calls.at(-1)?.error?.message ?? 'unknown error'}`)
      if (r.stoppedBy === 'limit') throw new Error(`${sub.name} stopped at the API call limit.`)
      return r.output || '(no answer)'
    },
  }
}

export async function runAgent(
  spec: AgentSpec, ctx: RunContext,
  opts: { history: Message[]; userText: string; parent?: { runId: string; toolCallId: string } },
): Promise<LoopResult> {
  const tools = await toolsFor(spec, ctx)
  return runLoop({
    conn: ctx.conn, model: ctx.model, settings: ctx.settings, signal: ctx.signal, fetchImpl: ctx.fetchImpl,
    system: systemFor(spec), history: opts.history, userText: opts.userText, tools,
    maxApiCalls: ctx.maxApiCalls ?? 8, onCall: ctx.onCall,
    meta: {
      agentId: spec.id, agentName: spec.name, runId: `${spec.id}#${++runCounter}`,
      parentRunId: opts.parent?.runId, parentToolCallId: opts.parent?.toolCallId,
    },
  })
}
