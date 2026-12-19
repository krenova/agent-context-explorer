// Each browser tab holds a lock on the session it has open, so two tabs never write to the same session.
// Uses the Web Locks API; where it is missing, every session counts as free.

const PREFIX = 'ace-session-'

/** Takes the lock for a session if no other tab has it. Returns a release function, or null if it is taken. */
export function tryLock(id: string): Promise<(() => void) | null> {
  const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined
  if (!locks) return Promise.resolve(() => {})
  return new Promise((resolve) => {
    void locks.request(PREFIX + id, { ifAvailable: true }, (lock) => {
      if (!lock) { resolve(null); return undefined }
      // Hold the lock until the returned function is called.
      return new Promise<void>((release) => resolve(() => release()))
    })
  })
}

/** Ids of the sessions that are open in any tab, this one included. */
export async function heldIds(): Promise<Set<string>> {
  const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined
  if (!locks) return new Set()
  const q = await locks.query()
  return new Set((q.held ?? []).map((l) => l.name ?? '').filter((n) => n.startsWith(PREFIX)).map((n) => n.slice(PREFIX.length)))
}
