// Sessions saved in the browser's database (IndexedDB). The list and the full sessions sit in two
// stores, so the session list can be drawn without reading every API call of every session.
import { metaOf, sortNewest, type Backend, type SessionMeta, type StoredSession } from '../../engine/session/library'

const DB = 'ace-sessions'
const META = 'meta'
const DATA = 'data'

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((ok, fail) => { r.onsuccess = () => ok(r.result); r.onerror = () => fail(r.error) })
}

function done(t: IDBTransaction): Promise<void> {
  return new Promise((ok, fail) => { t.oncomplete = () => ok(); t.onerror = () => fail(t.error); t.onabort = () => fail(t.error ?? new Error('Saving was cancelled.')) })
}

export function idbAvailable() {
  return typeof indexedDB !== 'undefined'
}

export async function idbBackend(): Promise<Backend> {
  const open = indexedDB.open(DB, 1)
  open.onupgradeneeded = () => {
    const db = open.result
    if (!db.objectStoreNames.contains(META)) db.createObjectStore(META, { keyPath: 'id' })
    if (!db.objectStoreNames.contains(DATA)) db.createObjectStore(DATA, { keyPath: 'id' })
  }
  const db = await req(open)
  return {
    list: async () => sortNewest(await req(db.transaction(META).objectStore(META).getAll() as IDBRequest<SessionMeta[]>)),
    get: async (id) => req(db.transaction(DATA).objectStore(DATA).get(id) as IDBRequest<StoredSession | undefined>),
    put: async (s) => {
      const t = db.transaction([META, DATA], 'readwrite')
      t.objectStore(META).put(metaOf(s))
      t.objectStore(DATA).put(s)
      await done(t)
    },
    remove: async (id) => {
      const t = db.transaction([META, DATA], 'readwrite')
      t.objectStore(META).delete(id)
      t.objectStore(DATA).delete(id)
      await done(t)
    },
    clear: async () => {
      const t = db.transaction([META, DATA], 'readwrite')
      t.objectStore(META).clear()
      t.objectStore(DATA).clear()
      await done(t)
    },
  }
}
