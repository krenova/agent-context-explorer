import type { Message } from '../providers'
import type { GNode } from '../setup/types'
import type { Turn } from '../tracing/model'
import { LIBRARY_FORMAT, LIBRARY_VERSION, SESSION_FORMAT, SESSION_VERSION, SessionError, type LibraryFile, type SavedConnection, type SessionFile } from './schema'

/** Replaces every occurrence of the key, in case it ended up inside a message or a header. */
export function scrub(text: string, secrets: string[]): string {
  return secrets.filter((s) => s.length >= 6).reduce((t, s) => t.split(s).join('•••'), text)
}

export interface SessionInput { name?: string; setup: GNode[]; turns: Turn[]; history: Message[]; memories?: Record<string, Message[]>; connection?: SavedConnection }

function toFile(input: SessionInput, now: Date): SessionFile {
  return {
    format: SESSION_FORMAT, version: SESSION_VERSION, savedAt: now.toISOString(), name: input.name,
    setup: input.setup, connection: input.connection, turns: input.turns, history: input.history, memories: input.memories,
  }
}

export function buildSession(input: SessionInput, secrets: string[] = [], now = new Date()): string {
  return scrub(JSON.stringify(toFile(input, now), null, 2), secrets)
}

/** Every session in one file, for "Download all". */
export function buildLibrary(inputs: SessionInput[], secrets: string[] = [], now = new Date()): string {
  const file: LibraryFile = { format: LIBRARY_FORMAT, version: LIBRARY_VERSION, savedAt: now.toISOString(), sessions: inputs.map((i) => toFile(i, now)) }
  return scrub(JSON.stringify(file, null, 2), secrets)
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/** Reads a session file and checks its shape well enough that the app cannot break on it. */
export function parseSession(text: string): SessionFile {
  let raw: unknown
  try { raw = JSON.parse(text) } catch { throw new SessionError('This is not a JSON file.') }
  return checkSession(raw)
}

/** Reads a file with one session or many ("Download all"), and returns its sessions. */
export function parseSessions(text: string): SessionFile[] {
  let raw: unknown
  try { raw = JSON.parse(text) } catch { throw new SessionError('This is not a JSON file.') }
  if (isObj(raw) && raw.format === LIBRARY_FORMAT) {
    if (typeof raw.version !== 'number' || raw.version > LIBRARY_VERSION) throw new SessionError('This file comes from a newer version of the explorer.')
    if (!Array.isArray(raw.sessions) || !raw.sessions.length) throw new SessionError('This file has no sessions in it.')
    return raw.sessions.map((s, i) => {
      try { return checkSession(s) } catch (e) { throw new SessionError(`Session ${i + 1} in this file: ${(e as Error).message}`) }
    })
  }
  return [checkSession(raw)]
}

function checkSession(raw: unknown): SessionFile {
  if (!isObj(raw) || raw.format !== SESSION_FORMAT) throw new SessionError('This file was not saved by the Agent Context Explorer.')
  if (typeof raw.version !== 'number' || raw.version > SESSION_VERSION) throw new SessionError('This file comes from a newer version of the explorer.')
  const setup = raw.setup
  if (!Array.isArray(setup) || !setup.every((n) => isObj(n) && typeof n.id === 'string' && typeof n.kind === 'string' && typeof n.x === 'number' && typeof n.y === 'number')) {
    throw new SessionError('The setup in this file is damaged.')
  }
  if (!(setup as GNode[]).some((n) => n.kind === 'user' || (n.kind as string) === 'orch')) throw new SessionError('The setup in this file has no Start.')
  const turns = raw.turns ?? []
  const history = raw.history ?? []
  if (!Array.isArray(turns) || !turns.every((t) => isObj(t) && typeof t.user === 'string' && Array.isArray(t.calls))) throw new SessionError('The turns in this file are damaged.')
  if (!Array.isArray(history)) throw new SessionError('The history in this file is damaged.')
  const memories = isObj(raw.memories) && Object.values(raw.memories).every(Array.isArray) ? raw.memories as Record<string, Message[]> : undefined
  const conn = isObj(raw.connection) ? { ...raw.connection } as Record<string, unknown> : undefined
  if (conn) delete conn.apiKey
  return {
    format: SESSION_FORMAT, version: raw.version, savedAt: String(raw.savedAt ?? ''),
    name: typeof raw.name === 'string' && raw.name.trim() ? raw.name.slice(0, 120) : undefined,
    setup: setup as GNode[], connection: conn as SavedConnection | undefined,
    turns: (turns as Turn[]).map((t) => ({ ...t, warnings: t.warnings ?? [] })), history: history as Message[], memories,
  }
}

export function sessionFileName(kind: 'session' | 'sessions' | 'setup', now = new Date()) {
  const p = (n: number) => String(n).padStart(2, '0')
  return `ace-${kind}-${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}-${p(now.getHours())}${p(now.getMinutes())}.json`
}

export function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
  const a = Object.assign(document.createElement('a'), { href: url, download: name })
  document.body.append(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
