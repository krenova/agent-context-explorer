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
  /** The name shown in the session list. Older files have none. */
  name?: string
  /** The architecture: nodes, settings and canvas positions. */
  setup: GNode[]
  connection?: SavedConnection
  /** One record per user message, with every API call. Empty when only a setup is saved. */
  turns: Turn[]
  /** The conversation: your messages and the final answers. (Older files: the orchestrator's history.) */
  history: Message[]
  /** Each agent node's own history, by node id, so the conversation can carry on. Older files have none. */
  memories?: Record<string, Message[]>
}

/** Several sessions in one file ("Download all"). */
export const LIBRARY_FORMAT = 'agent-context-explorer-sessions'
export const LIBRARY_VERSION = 1

export interface LibraryFile {
  format: typeof LIBRARY_FORMAT
  version: number
  savedAt: string
  sessions: SessionFile[]
}

export class SessionError extends Error {}
