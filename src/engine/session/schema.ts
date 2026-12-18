// The session file: everything needed to look at a conversation again, and nothing secret.
import type { Message } from '../providers'
import type { GNode } from '../setup/types'
import type { Turn } from '../tracing/model'

export const SESSION_FORMAT = 'agent-context-explorer-session'
export const SESSION_VERSION = 1

/** Connection details worth restoring. The API key is never part of a file. */
export interface SavedConnection {
  presetId?: string
  protocol?: string
  baseUrl?: string
  model?: string
}

export interface SessionFile {
  format: typeof SESSION_FORMAT
  version: number
  savedAt: string
  /** The architecture: nodes, settings and canvas positions. */
  setup: GNode[]
  connection?: SavedConnection
  /** One record per user message, with every API call. Empty when only a setup is saved. */
  turns: Turn[]
  /** The orchestrator's message history, so the conversation can carry on. */
  history: Message[]
}

export class SessionError extends Error {}
