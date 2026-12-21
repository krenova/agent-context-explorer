// Sessions kept in the browser: one per conversation, each with its own copy of the architecture.
// The storage itself (IndexedDB, or memory only) sits behind the small Backend interface so it can be tested.
import type { Message } from '../providers'
import type { GNode } from '../setup/types'
import type { Turn } from '../tracing/model'
import { scrub, type SessionInput } from './io'
import type { SavedConnection, SessionFile } from './schema'

export interface StoredSession {
  id: string
  /** Set when the user renames the session. Otherwise the first message names it. */
  name?: string
  createdAt: number
  updatedAt: number
  setup: GNode[]
  turns: Turn[]
  history: Message[]
  /** Each agent node's own history, by node id. Older sessions have none. */
  memories?: Record<string, Message[]>
  connection?: SavedConnection
  /** Set when the session was opened from a built-in architecture; its lesson notes are shown with it. */
  presetId?: string
  /** A recorded example (no API key was used). */
  example?: boolean
}

/** What the session list needs, without the (large) turns. */
export interface SessionMeta {
  id: string
  name?: string
  createdAt: number
  updatedAt: number
  turnCount: number
  /** The first user message, shortened. */
  preview: string
  presetId?: string
  example?: boolean
}

export interface Backend {
  /** Newest first. */
  list(): Promise<SessionMeta[]>
  get(id: string): Promise<StoredSession | undefined>
  put(s: StoredSession): Promise<void>
  remove(id: string): Promise<void>
  clear(): Promise<void>
}

export function metaOf(s: StoredSession): SessionMeta {
  const first = s.turns[0]?.user.replace(/\s+/g, ' ').trim() ?? ''
  return {
    id: s.id, name: s.name, createdAt: s.createdAt, updatedAt: s.updatedAt, turnCount: s.turns.length,
    preview: first.length > 60 ? `${first.slice(0, 57)}…` : first,
    ...(s.presetId ? { presetId: s.presetId } : {}), ...(s.example ? { example: true } : {}),
  }
}

export function displayName(m: Pick<SessionMeta, 'name' | 'preview'>): string {
  return m.name?.trim() || m.preview || 'New session'
}

export const sortNewest = (ms: SessionMeta[]) => [...ms].sort((a, b) => b.updatedAt - a.updatedAt)

const makeId = () => (globalThis.crypto?.randomUUID?.() ?? `s-${Date.now()}-${Math.random().toString(36).slice(2)}`)

export function newSession(setup: GNode[], now = Date.now()): StoredSession {
  return { id: makeId(), createdAt: now, updatedAt: now, setup: structuredClone(setup), turns: [], history: [] }
}

/** A copy with the same architecture and conversation, so the user can change one thing and compare. */
export function duplicateSession(s: StoredSession, now = Date.now()): StoredSession {
  return { ...structuredClone(s), id: makeId(), name: `${displayName(metaOf(s))} (copy)`, createdAt: now, updatedAt: now }
}

export function fromFile(f: SessionFile, now = Date.now()): StoredSession {
  const t = Date.parse(f.savedAt)
  return {
    id: makeId(), name: f.name, createdAt: now, updatedAt: Number.isFinite(t) ? Math.min(t, now) : now,
    setup: f.setup, turns: f.turns, history: f.history, memories: f.memories, connection: f.connection,
  }
}

export function toInput(s: StoredSession): SessionInput {
  return { name: displayName(metaOf(s)), setup: s.setup, turns: s.turns, history: s.history, memories: s.memories, connection: s.connection }
}

/** Removes the API key wherever it might appear before anything is stored. */
export function clean(s: StoredSession, secrets: string[]): StoredSession {
  if (!secrets.some((k) => k.length >= 6)) return s
  return JSON.parse(scrub(JSON.stringify(s), secrets)) as StoredSession
}

/** Keeps sessions in this tab only ("Don't keep sessions on this device"). */
export function memoryBackend(initial: StoredSession[] = []): Backend {
  const all = new Map(initial.map((s) => [s.id, structuredClone(s)]))
  return {
    list: async () => sortNewest([...all.values()].map(metaOf)),
    get: async (id) => { const s = all.get(id); return s && structuredClone(s) },
    put: async (s) => { all.set(s.id, structuredClone(s)) },
    remove: async (id) => { all.delete(id) },
    clear: async () => { all.clear() },
  }
}

/** Copies every session from one backend to another (used when the "keep" switch changes). */
export async function copyAll(from: Backend, to: Backend) {
  for (const m of await from.list()) {
    const s = await from.get(m.id)
    if (s) await to.put(s)
  }
}
