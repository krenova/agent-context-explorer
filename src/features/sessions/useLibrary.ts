import { useCallback, useEffect, useRef, useState } from 'react'
import { quarantineCode } from '../../engine/agents/rules'
import type { Message } from '../../engine/providers'
import { buildLibrary, buildSession, parseSessions } from '../../engine/session/io'
import {
  clean, copyAll, duplicateSession, fromFile, memoryBackend, newSession, toInput,
  type Backend, type SessionMeta, type StoredSession,
} from '../../engine/session/library'
import type { SavedConnection } from '../../engine/session/schema'
import type { GNode } from '../../engine/setup/types'
import type { Turn } from '../../engine/tracing/model'
import { withDefaults } from '../architecture/useArchitecture'
import { migrateSession } from '../../engine/setup/unify'
import { idbAvailable, idbBackend } from './idb'
import { heldIds, tryLock } from './locks'

const KEEP_KEY = 'ace-keep-sessions'
const CHANNEL = 'ace-sessions'
const SAVE_DELAY = 600

export interface Current { setup: GNode[]; turns: Turn[]; history: Message[]; memories: Record<string, Message[]>; connection?: SavedConnection }

interface Options {
  /** The API key and anything else that must never be stored. */
  secrets: string[]
  /** What is on screen now, read when the session is saved. */
  current: () => Current
  /** Shows a session on screen (architecture and conversation). */
  onOpen: (s: StoredSession) => void
}

const readKeep = () => { try { return localStorage.getItem(KEEP_KEY) !== 'no' } catch { return true } }

/** The sessions in this browser, the one open in this tab, and the actions on them. */
export function useLibrary(opts: Options) {
  const o = useRef(opts)
  o.current = opts
  const backend = useRef<Backend>(memoryBackend())
  const active = useRef<StoredSession | null>(null)
  const release = useRef<(() => void) | null>(null)
  const lastSaved = useRef('')
  const timer = useRef(0)
  const queue = useRef<Promise<unknown>>(Promise.resolve())
  const channel = useRef<BroadcastChannel | null>(null)

  const [ready, setReady] = useState(false)
  const [keep, setKeepState] = useState(readKeep)
  const [list, setList] = useState<SessionMeta[]>([])
  const [activeId, setActiveId] = useState<string | null>(null)
  /** Sessions open in another tab: they cannot be opened or deleted here. */
  const [elsewhere, setElsewhere] = useState<Set<string>>(new Set())
  const [error, setError] = useState<string | null>(null)

  /** Runs storage work one step at a time, so a save never races a switch. */
  const run = useCallback(<T,>(f: () => Promise<T>): Promise<T> => {
    const next = queue.current.then(f, f)
    queue.current = next.catch(() => undefined)
    return next
  }, [])

  const refresh = useCallback(async () => {
    const [ms, held] = await Promise.all([backend.current.list(), heldIds()])
    setList(ms)
    held.delete(active.current?.id ?? '')
    setElsewhere(held)
  }, [])

  const announce = () => channel.current?.postMessage('changed')

  const fingerprint = (s: StoredSession) => JSON.stringify([s.name, s.setup, s.turns.length, s.turns.at(-1)?.id, s.history.length])

  /** Writes what is on screen into the open session, if anything changed. */
  const flush = useCallback(async () => {
    window.clearTimeout(timer.current)
    const a = active.current
    if (!a) return
    const c = o.current.current()
    const next: StoredSession = { ...a, setup: c.setup, turns: c.turns, history: c.history, memories: c.memories, connection: c.connection }
    const fp = fingerprint(next)
    if (fp === lastSaved.current) return
    next.updatedAt = Date.now()
    try {
      await backend.current.put(clean(next, o.current.secrets))
      active.current = next
      lastSaved.current = fp
      setError(null)
      await refresh()
      announce()
    } catch (e) {
      setError(`This session could not be saved (${(e as Error).message || 'storage is full'}). Download it to keep a copy.`)
    }
  }, [refresh])

  const scheduleSave = useCallback(() => {
    if (!active.current) return
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => { void run(flush) }, SAVE_DELAY)
  }, [run, flush])

  /** Makes `s` the open session: takes its lock and shows it. */
  const show = useCallback(async (stored: StoredSession, lock: () => void) => {
    // Fill in fields older setups lack now, so opening a session does not count as a change.
    const m = migrateSession(stored)
    const s = { ...m, setup: withDefaults(m.setup) }
    // Reopening the same session keeps its lock.
    if (release.current !== lock) release.current?.()
    release.current = lock
    active.current = s
    lastSaved.current = fingerprint(s)
    setActiveId(s.id)
    o.current.onOpen(s)
    await refresh()
  }, [refresh])

  const startNew = useCallback(async (setup: GNode[], extra: Partial<StoredSession> = {}) => {
    const s = { ...newSession(setup), ...extra }
    await backend.current.put(s)
    const lock = (await tryLock(s.id)) ?? (() => {})
    await show(s, lock)
    announce()
  }, [show])

  /** Opens the newest session no other tab has, or starts a new one. */
  const openFree = useCallback(async (setup: GNode[], skip?: string) => {
    for (const m of await backend.current.list()) {
      if (m.id === skip) continue
      const lock = await tryLock(m.id)
      if (!lock) continue
      const s = await backend.current.get(m.id)
      if (s) { await show(s, lock); return }
      lock()
    }
    await startNew(setup)
  }, [show, startNew])

  // Start-up: pick the storage, then open a session.
  useEffect(() => {
    let alive = true
    void run(async () => {
      if (readKeep() && idbAvailable()) {
        try { backend.current = await idbBackend() } catch {
          setError('This browser would not let the explorer save sessions, so they last only until the tab closes.')
        }
      }
      if (!alive) return
      await openFree(o.current.current().setup)
      setReady(true)
    })
    const bc = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(CHANNEL) : null
    channel.current = bc
    if (bc) bc.onmessage = () => { void refresh() }
    const hide = () => { if (document.visibilityState === 'hidden') void run(flush) }
    document.addEventListener('visibilitychange', hide)
    return () => {
      alive = false
      bc?.close()
      document.removeEventListener('visibilitychange', hide)
      release.current?.()
    }
  }, [run, openFree, refresh, flush])

  /** Moves this tab's sessions between the browser database and memory. */
  const applyKeep = useCallback(async (on: boolean, everything: boolean) => {
    await flush()
    const from = backend.current
    if (on) {
      if (!idbAvailable()) throw new Error('This browser cannot save sessions.')
      const to = await idbBackend()
      await copyAll(from, to)
      backend.current = to
    } else {
      const to = memoryBackend()
      if (everything) await copyAll(from, to)
      else if (active.current) await to.put(active.current)
      if (everything) await from.clear()
      backend.current = to
    }
    setKeepState(on)
    await refresh()
  }, [flush, refresh])

  // Another tab changed the "keep" switch: follow it.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== KEEP_KEY) return
      void run(() => applyKeep(e.newValue !== 'no', false)).catch(() => undefined)
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [run, applyKeep])

  const busyGuard = <A extends unknown[], T>(f: (...a: A) => Promise<T>) => (...a: A) => run(() => f(...a))

  return {
    ready, keep, list, activeId, elsewhere, error,
    activeMeta: list.find((m) => m.id === activeId) ?? null,
    scheduleSave,
    flush: () => run(flush),

    setKeep: busyGuard(async (on: boolean) => {
      try { localStorage.setItem(KEEP_KEY, on ? 'yes' : 'no') } catch { /* private mode */ }
      await applyKeep(on, true)
      announce()
    }),

    /** A new, empty conversation with the given architecture (and a name, e.g. from a built-in architecture). */
    create: busyGuard(async (setup: GNode[], extra: { name?: string; presetId?: string } = {}) => { await flush(); await startNew(setup, extra) }),

    /** Uses this architecture: in the open session if it has no turns yet, otherwise in a new session. */
    useArchitecture: busyGuard(async (setup: GNode[], extra: { name?: string; presetId?: string } = {}) => {
      await flush()
      const a = active.current
      if (a && !o.current.current().turns.length) {
        const next: StoredSession = { ...a, setup: structuredClone(setup), name: extra.name ?? a.name, presetId: extra.presetId, example: undefined, updatedAt: Date.now() }
        await backend.current.put(clean(next, o.current.secrets))
        await show(next, release.current ?? (() => {}))
        announce()
        return
      }
      await startNew(setup, extra)
    }),

    /** Adds a finished session (a recorded example) and opens it. */
    addSession: busyGuard(async (s: { name: string; setup: GNode[]; turns: Turn[]; history: Message[]; memories?: Record<string, Message[]>; presetId?: string; example?: boolean }) => {
      await flush()
      const stored: StoredSession = { ...newSession(s.setup), name: s.name, turns: s.turns, history: s.history, memories: s.memories, presetId: s.presetId, example: s.example }
      await backend.current.put(stored)
      const lock = (await tryLock(stored.id)) ?? (() => {})
      await show(stored, lock)
      announce()
    }),

    duplicate: busyGuard(async () => {
      await flush()
      if (!active.current) return
      const copy = duplicateSession(active.current)
      await backend.current.put(copy)
      await show(copy, (await tryLock(copy.id)) ?? (() => {}))
      announce()
    }),

    switchTo: busyGuard(async (id: string) => {
      if (id === active.current?.id) return true
      await flush()
      const lock = await tryLock(id)
      if (!lock) { await refresh(); return false }
      const s = await backend.current.get(id)
      if (!s) { lock(); await refresh(); return false }
      await show(s, lock)
      return true
    }),

    rename: busyGuard(async (id: string, name: string) => {
      const trimmed = name.trim().slice(0, 120) || undefined
      if (id === active.current?.id) {
        active.current = { ...active.current, name: trimmed }
        await flush()
        return
      }
      const s = await backend.current.get(id)
      if (!s) return
      await backend.current.put({ ...s, name: trimmed })
      await refresh()
      announce()
    }),

    remove: busyGuard(async (id: string) => {
      if ((await heldIds()).has(id) && id !== active.current?.id) return false
      await backend.current.remove(id)
      if (id === active.current?.id) {
        const setup = active.current.setup
        active.current = null
        await openFree(setup, id)
      } else await refresh()
      announce()
      return true
    }),

    /** Deletes every session except those open in other tabs, then starts afresh. Returns how many were kept. */
    removeAll: busyGuard(async () => {
      const held = await heldIds()
      const mine = active.current?.id
      let kept = 0
      for (const m of await backend.current.list()) {
        if (held.has(m.id) && m.id !== mine) { kept++; continue }
        await backend.current.remove(m.id)
      }
      const setup = active.current?.setup ?? o.current.current().setup
      active.current = null
      await startNew(setup)
      announce()
      return kept
    }),

    exportOne: busyGuard(async (id: string) => {
      await flush()
      const s = id === active.current?.id ? active.current : await backend.current.get(id)
      return s ? buildSession(toInput(s), o.current.secrets) : null
    }),

    exportAll: busyGuard(async () => {
      await flush()
      const all: StoredSession[] = []
      for (const m of await backend.current.list()) {
        const s = await backend.current.get(m.id)
        if (s) all.push(s)
      }
      return buildLibrary(all.map(toInput), o.current.secrets)
    }),

    /** Adds the sessions in a file next to the existing ones. Opens it when there is just one. Throws on a bad file. */
    importText: busyGuard(async (text: string) => {
      const files = parseSessions(text)
      await flush()
      // Code hooks from a file arrive switched off, so nobody runs code they have not read.
      let codeHooks = 0
      const added = files.map((f) => {
        const s = fromFile(f)
        const q = quarantineCode(s.setup)
        codeHooks += q.count
        return { ...s, setup: q.nodes }
      })
      for (const s of added) await backend.current.put(clean(s, o.current.secrets))
      if (added.length === 1) await show(added[0], (await tryLock(added[0].id)) ?? (() => {}))
      else await refresh()
      announce()
      return { sessions: added.length, codeHooks }
    }),

    refresh: () => run(refresh),
  }
}

export type Library = ReturnType<typeof useLibrary>
