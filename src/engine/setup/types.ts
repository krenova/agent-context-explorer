// The architecture the user draws on the canvas. This graph is the single source of truth:
// the canvas edits it, and the agents are built from it.

export type NodeKind = 'user' | 'orch' | 'agent' | 'skill' | 'tool' | 'mcp'

export interface GNode {
  id: string
  kind: NodeKind
  /** Display name. For a skill this is its name; for an agent it becomes its tool name. */
  title: string
  /** Agent: what the orchestrator sees as the tool description. Skill: one-line description. Tool/MCP: a note. */
  desc: string
  /** Orchestrator and agents: system instructions. Skills: the SKILL.md text loaded on demand. */
  body?: string
  /** The agent that owns this node (skills, tools, MCP servers) or the orchestrator (agents). */
  parent?: string
  x: number
  y: number
  /** Tool nodes: the built-in tool's name. */
  builtin?: string
  /** MCP nodes: server URL. */
  url?: string
  /** MCP nodes: comma-separated tool names to allow; empty means all. */
  allow?: string
}

export const HOST_KINDS: NodeKind[] = ['orch', 'agent']
export const LEAF_KINDS: NodeKind[] = ['skill', 'tool', 'mcp']

export interface SkillSpec { name: string; description: string; body: string }
export interface McpSpec { id: string; name: string; url: string; allow: string[] }

/** A runnable agent, derived from the graph. Sub-agents nest inside their parent. */
export interface AgentSpec {
  id: string
  name: string
  /** How the parent sees this agent: the name of the tool that delegates to it. */
  toolName: string
  description: string
  instructions: string
  skills: SkillSpec[]
  builtins: string[]
  mcp: McpSpec[]
  subagents: AgentSpec[]
}
