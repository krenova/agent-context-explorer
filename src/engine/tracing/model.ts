import type { CallRecord } from '../providers'
import type { Step } from './live'

/** One user message and everything that happened to answer it. */
export interface Turn {
  id: number
  /** 1-based number shown to the user. */
  n: number
  user: string
  output: string
  stoppedBy: 'done' | 'limit' | 'error'
  /** Every API call made for this turn, in order. */
  calls: CallRecord[]
  /** How many messages were in the history before this turn started. */
  historyLen: number
  durationMs: number
  error?: string
  /** Things that did not stop the run but the user should know, e.g. an MCP server that could not be reached. */
  warnings: string[]
  /** What happened along the way, as shown live in the chat (thinking, tool calls, sub-agents, hooks). */
  steps?: Step[]
}
