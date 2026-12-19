import { useCallback, useEffect, useState } from 'react'
import type { GNode } from '../../engine/setup/types'

/** An architecture the user saved, to come back to or start new sessions from. Kept in this browser. */
export interface SavedArchitecture {
  id: string
  name: string
  savedAt: number
  setup: GNode[]
}

const KEY = 'ace-architectures-v1'

function read(): SavedArchitecture[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]') as SavedArchitecture[]
    return Array.isArray(v) ? v.filter((a) => a && typeof a.id === 'string' && Array.isArray(a.setup)) : []
  } catch { return [] }
}

export function useSavedArchitectures() {
  const [list, setList] = useState<SavedArchitecture[]>(read)
  const [error, setError] = useState<string | null>(null)

  const write = useCallback((next: SavedArchitecture[]) => {
    try { localStorage.setItem(KEY, JSON.stringify(next)); setList(next); setError(null) } catch (e) {
      setError(`Could not save (${(e as Error).message || 'storage is full'}). Download the architecture instead.`)
    }
  }, [])

  // Other tabs saving or deleting.
  useEffect(() => {
    const on = (e: StorageEvent) => { if (e.key === KEY) setList(read()) }
    window.addEventListener('storage', on)
    return () => window.removeEventListener('storage', on)
  }, [])

  return {
    list, error,
    save: (name: string, setup: GNode[]) => {
      const a: SavedArchitecture = { id: globalThis.crypto?.randomUUID?.() ?? `a-${Date.now()}`, name: name.trim().slice(0, 80) || 'My architecture', savedAt: Date.now(), setup: structuredClone(setup) }
      write([a, ...read()])
      return a
    },
    /** Saves over an existing one, keeping its name. */
    overwrite: (id: string, setup: GNode[]) => write(read().map((a) => (a.id === id ? { ...a, setup: structuredClone(setup), savedAt: Date.now() } : a))),
    rename: (id: string, name: string) => write(read().map((a) => (a.id === id ? { ...a, name: name.trim().slice(0, 80) || a.name } : a))),
    remove: (id: string) => write(read().filter((a) => a.id !== id)),
  }
}

export type SavedArchitectures = ReturnType<typeof useSavedArchitectures>
