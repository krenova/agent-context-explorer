import type { Message } from '../providers'
import type { GNode } from '../setup/types'
import type { Turn } from '../tracing/model'
import { SESSION_FORMAT, SESSION_VERSION, SessionError, type SavedConnection, type SessionFile } from './schema'

/** Replaces every occurrence of the key, in case it ended up inside a message or a header. */
function scrub(text: string, secrets: string[]): string {
  return secrets.filter((s) => s.length >= 6).reduce((t, s) => t.split(s).join('•••'), text)
}

export function buildSession(
  input: { setup: GNode[]; turns: Turn[]; history: Message[]; connection?: SavedConnection },
  secrets: string[] = [], now = new Date(),
): string {
  const file: SessionFile = {
    format: SESSION_FORMAT, version: SESSION_VERSION, savedAt: now.toISOString(),
    setup: input.setup, connection: input.connection, turns: input.turns, history: input.history,
  }
  return scrub(JSON.stringify(file, null, 2), secrets)
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/** Reads a session file and checks its shape well enough that the app cannot break on it. */
export function parseSession(text: string): SessionFile {
  let raw: unknown
  try { raw = JSON.parse(text) } catch { throw new SessionError('This is not a JSON file.') }
  if (!isObj(raw) || raw.format !== SESSION_FORMAT) throw new SessionError('This file was not saved by the Agent Context Explorer.')
  if (typeof raw.version !== 'number' || raw.version > SESSION_VERSION) throw new SessionError('This file comes from a newer version of the explorer.')
  const setup = raw.setup
  if (!Array.isArray(setup) || !setup.every((n) => isObj(n) && typeof n.id === 'string' && typeof n.kind === 'string' && typeof n.x === 'number' && typeof n.y === 'number')) {
    throw new SessionError('The setup in this file is damaged.')
  }
  if (!(setup as GNode[]).some((n) => n.kind === 'orch')) throw new SessionError('The setup in this file has no orchestrator.')
  const turns = raw.turns ?? []
  const history = raw.history ?? []
  if (!Array.isArray(turns) || !turns.every((t) => isObj(t) && typeof t.user === 'string' && Array.isArray(t.calls))) throw new SessionError('The turns in this file are damaged.')
  if (!Array.isArray(history)) throw new SessionError('The history in this file is damaged.')
  const conn = isObj(raw.connection) ? { ...raw.connection } as Record<string, unknown> : undefined
  if (conn) delete conn.apiKey
  return {
    format: SESSION_FORMAT, version: raw.version, savedAt: String(raw.savedAt ?? ''),
    setup: setup as GNode[], connection: conn as SavedConnection | undefined,
    turns: (turns as Turn[]).map((t) => ({ ...t, warnings: t.warnings ?? [] })), history: history as Message[],
  }
}

export function sessionFileName(kind: 'session' | 'setup', now = new Date()) {
  const p = (n: number) => String(n).padStart(2, '0')
  return `ace-${kind}-${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}-${p(now.getHours())}${p(now.getMinutes())}.json`
}

export function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
  const a = Object.assign(document.createElement('a'), { href: url, download: name })
  document.body.append(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
