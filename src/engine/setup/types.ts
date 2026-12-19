// The architecture the user draws on the canvas. This graph is the single source of truth:
// the canvas edits it, and the agents are built from it.

export type NodeKind = 'user' | 'orch' | 'agent' | 'skill' | 'tool' | 'mcp' | 'kb' | 'hook'

export type MemoryStrategy = 'all' | 'last_n' | 'summarise' | 'token_budget'

/** What an agent remembers. The orchestrator uses `strategy`; a sub-agent also has `betweenTasks`. */
export interface MemorySettings {
  strategy: MemoryStrategy
  /** For last_n and summarise: how many recent turns (or tasks) are kept word for word. */
  turns: number
  /** For token_budget: oldest turns are dropped until the history fits. */
  tokens: number
  /** Sub-agents only: start each delegated task empty, or remember the last few tasks. */
  betweenTasks: 'fresh' | 'remember_last'
  rememberTasks: number
}

/** Per run. 0 means no limit (API calls always have a limit). */
export interface LimitSettings {
  maxApiCalls: number
  maxToolCalls: number
  maxTokens: number
}

export const DEFAULT_MEMORY: MemorySettings = { strategy: 'all', turns: 10, tokens: 8000, betweenTasks: 'fresh', rememberTasks: 3 }
export const DEFAULT_LIMITS: LimitSettings = { maxApiCalls: 8, maxToolCalls: 0, maxTokens: 0 }
export const DEFAULT_RETRIES = 1

export type KbMode = 'inject' | 'tool'
/** When a hook runs. An LLM judge supports 'output' and 'tool_call'; rules and code support all four. */
export type HookEvent = 'turn_start' | 'tool_call' | 'tool_result' | 'output'
export type HookOnFail = 'retry' | 'block' | 'warn'
/** llm: a model answers a yes/no question. rule: a fixed check picked from a menu. code: the user's JavaScript. */
export type HookType = 'llm' | 'rule' | 'code'

/** A deterministic check. `check` says when the hook FAILS. */
export interface HookRule {
  check: 'contains' | 'missing' | 'matches' | 'no_match' | 'longer_than' | 'not_json' | 'tool_in' | 'none'
  /** Text, a regular expression, a number of characters, or comma-separated tool names. */
  value: string
  caseSensitive?: boolean
  /** Added to the message (turn_start) or to the tool result (tool_result) when the check passes. */
  inject?: string
}

export const DEFAULT_RULE: HookRule = { check: 'contains', value: '', caseSensitive: false, inject: '' }

export interface KbDoc { name: string; text: string }

export interface GNode {
  id: string
  kind: NodeKind
  /** Display name. For a skill this is its name; for an agent it becomes its tool name. */
  title: string
  /** Agent: what the orchestrator sees as the tool description. Skill: one-line description. Tool/MCP: a note. */
  desc: string
  /** Orchestrator and agents: system instructions. Skills: the SKILL.md text loaded on demand. */
  body?: string
  /** The agent that owns this node (skills, tools, MCP servers, knowledge bases, hooks) or the orchestrator (agents). */
  parent?: string
  x: number
  y: number
  /** Tool nodes: the built-in tool's name. */
  builtin?: string
  /** MCP nodes: server URL. */
  url?: string
  /** MCP nodes: comma-separated tool names to allow; empty means all. */
  allow?: string
  /** Orchestrator and agents. */
  memory?: MemorySettings
  limits?: LimitSettings
  /** Tool and MCP nodes: how often a failing tool may be tried again. */
  retries?: number
  /** Knowledge bases. */
  kbMode?: KbMode
  docs?: KbDoc[]
  topK?: number
  /** Hooks. Older setups have no type: they are LLM judges. */
  hookType?: HookType
  hookEvent?: HookEvent
  rule?: HookRule
  /** Code hooks: the body of a JavaScript function that receives `input`. */
  code?: string
  /** Code hooks: what happens when the code throws or takes too long. */
  onError?: 'pass' | 'fail'
  /** Hooks: switched off (for example, a code hook that came from a file). */
  disabled?: boolean
  /** The yes/no question the judge answers about the output or the tool call. */
  question?: string
  onFail?: HookOnFail
  /** Judge model; empty means the same model as the agent. */
  judgeModel?: string
  /** Orchestrator: add formatting instructions (Markdown, LaTeX, mermaid) to its system prompt. Default on. */
  formatHint?: boolean
}

export const HOST_KINDS: NodeKind[] = ['orch', 'agent']
export const LEAF_KINDS: NodeKind[] = ['skill', 'tool', 'mcp', 'kb', 'hook']

export interface SkillSpec { name: string; description: string; body: string }
export interface McpSpec { id: string; name: string; url: string; allow: string[]; retries: number }
export interface KbSpec { id: string; name: string; mode: KbMode; docs: KbDoc[]; topK: number }
export interface HookSpec {
  id: string; name: string; type: HookType; event: HookEvent; onFail: HookOnFail
  /** LLM judge. */
  question: string; model: string
  rule?: HookRule
  code?: string
  onError?: 'pass' | 'fail'
}

/** A runnable agent, derived from the graph. Sub-agents nest inside their parent. */
export interface AgentSpec {
  id: string
  name: string
  /** How the parent sees this agent: the name of the tool that delegates to it. */
  toolName: string
  description: string
  instructions: string
  /** Formatting instructions added after the instructions (the chat renders Markdown, LaTeX and mermaid). */
  formatting?: string
  memory: MemorySettings
  limits: LimitSettings
  skills: SkillSpec[]
  builtins: string[]
  /** Retry allowance for each built-in tool, by tool name. */
  toolRetries: Record<string, number>
  mcp: McpSpec[]
  kbs: KbSpec[]
  hooks: HookSpec[]
  subagents: AgentSpec[]
}

/** Added to the orchestrator's system prompt so its answers use what the chat can display. */
export const FORMAT_HINT =
  'Formatting: the chat shows your replies as Markdown. Use headings, lists, tables and code blocks where they help. ' +
  'Write maths in LaTeX: $...$ inline and $$...$$ on its own lines. ' +
  'For a diagram, write a fenced code block with the language "mermaid" (for example a flowchart or sequence diagram). ' +
  'Keep simple answers short and plain.'
