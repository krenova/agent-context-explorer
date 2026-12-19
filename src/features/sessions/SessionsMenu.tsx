import { useEffect, useRef, useState } from 'react'
import { displayName, type SessionMeta } from '../../engine/session/library'
import { download, sessionFileName } from '../../engine/session/io'
import { OpenFile } from '../../shared/OpenFile'
import { PRESETS, type Preset } from '../../engine/samples/presets'
import type { Library } from './useLibrary'

function ago(t: number, now = Date.now()) {
  const s = Math.round((now - t) / 1000)
  if (s < 45) return 'just now'
  const m = Math.round(s / 60)
  if (m < 60) return `${m} min ago`
  const h = Math.round(m / 60)
  if (h < 24) return `${h} h ago`
  return new Date(t).toLocaleDateString()
}

const fileSafe = (name: string) => name.replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).toLowerCase()

interface Props {
  /** Opens a built-in architecture's recorded example as a new session. */
  onExample: (p: Preset) => void
  lib: Library
  /** A turn is running: switching sessions would lose it. */
  busy: boolean
  /** Starts a new session with the current architecture. */
  onNew: () => void
}

export function SessionsMenu({ lib, busy, onNew, onExample }: Props) {
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const button = useRef<HTMLButtonElement>(null)
  const name = lib.activeMeta ? displayName(lib.activeMeta) : 'Session'

  useEffect(() => {
    if (!open) return
    void lib.refresh()
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || editing) return
      e.stopPropagation(); setOpen(false); button.current?.focus()
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, editing])

  const flash = (text: string) => { setNote(text); window.setTimeout(() => setNote((n) => (n === text ? null : n)), 4000) }

  const downloadOne = async (m: SessionMeta) => {
    const text = await lib.exportOne(m.id)
    if (text) download(sessionFileName('session').replace('ace-session-', `ace-session-${fileSafe(displayName(m)) || 'untitled'}-`), text)
  }
  const downloadAll = async () => download(sessionFileName('sessions'), await lib.exportAll())

  const remove = async (m: SessionMeta) => {
    if (!window.confirm(`Delete "${displayName(m)}"? This cannot be undone. Download it first if you want a copy.`)) return
    if (!(await lib.remove(m.id))) flash('That session is open in another tab, so it was not deleted.')
  }
  const removeAll = async () => {
    if (!window.confirm('Delete every session in this browser? This cannot be undone. Use "Download all" first if you want a copy.')) return
    const kept = await lib.removeAll()
    flash(kept ? `Deleted. ${kept} session${kept === 1 ? ' is' : 's are'} open in another tab and ${kept === 1 ? 'was' : 'were'} kept.` : 'All sessions deleted.')
  }
  const toggleKeep = async (on: boolean) => {
    if (!on && !window.confirm('Stop keeping sessions on this device? Sessions saved in this browser are deleted now, and new ones last only until the tab closes. Download them first if you want a copy.')) return
    try { await lib.setKeep(on) } catch (e) { flash((e as Error).message) }
  }

  const rowCls = (on: boolean) => `group flex items-start gap-1 rounded-lg border px-2 py-1.5 ${on
    ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/40' : 'border-transparent hover:bg-zinc-50 dark:hover:bg-zinc-800'}`
  const icon = 'shrink-0 rounded-md px-1.5 py-1 text-xs text-zinc-500 hover:bg-zinc-200 hover:text-zinc-900 disabled:opacity-30 dark:hover:bg-zinc-700 dark:hover:text-zinc-100'

  return (
    <div className="relative">
      <button ref={button} type="button" className="btn-outline flex max-w-56 items-center gap-2 px-2.5" aria-haspopup="dialog" aria-expanded={open}
        title="Sessions: switch, start, duplicate, download or delete" onClick={() => setOpen((v) => !v)}>
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden className="shrink-0">
          <path d="M4 6h16M4 12h16M4 18h10" />
        </svg>
        <span className="sr-only lg:not-sr-only lg:truncate">{name}</span>
        <span className="sr-only">(sessions)</span>
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} aria-hidden />
          <div role="dialog" aria-label="Sessions"
            className="card fixed inset-x-3 top-16 z-40 flex max-h-[80dvh] flex-col gap-3 p-3 sm:absolute sm:inset-x-auto sm:top-auto sm:right-0 sm:mt-2 sm:w-[24rem]">
            <div className="flex items-center gap-2">
              <div className="label flex-1">Sessions</div>
              <button className="btn-outline px-2.5 py-1.5 text-xs" disabled={busy} onClick={() => { onNew(); setOpen(false) }}
                title="An empty conversation with the same architecture">New</button>
              <button className="btn-outline px-2.5 py-1.5 text-xs" disabled={busy} onClick={() => { void lib.duplicate(); setOpen(false) }}
                title="A copy of this session (architecture and conversation), so you can change one thing and compare">Duplicate</button>
            </div>
            {busy && <p className="text-xs text-zinc-500">Wait for the turn to finish before switching sessions.</p>}
            {lib.error && <p className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700 dark:bg-red-950/50 dark:text-red-300">{lib.error}</p>}
            {note && <p role="status" className="rounded-lg bg-zinc-100 px-3 py-2 text-xs dark:bg-zinc-800">{note}</p>}

            <ul className="-mx-1 min-h-0 flex-1 space-y-1 overflow-y-auto px-1">
              {lib.list.map((m) => {
                const on = m.id === lib.activeId
                const away = lib.elsewhere.has(m.id)
                return (
                  <li key={m.id} className={rowCls(on)}>
                    {editing === m.id ? (
                      <form className="flex flex-1 gap-1" onSubmit={(e) => {
                        e.preventDefault()
                        const v = new FormData(e.currentTarget).get('name')
                        void lib.rename(m.id, String(v ?? '')); setEditing(null)
                      }}>
                        <input name="name" autoFocus defaultValue={m.name ?? displayName(m)} aria-label="Session name" className="field py-1"
                          onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setEditing(null) } }} />
                        <button className="btn px-2.5 py-1 text-xs">Save</button>
                      </form>
                    ) : (
                      <>
                        <button className="min-w-0 flex-1 text-left disabled:cursor-not-allowed" disabled={busy || away} aria-current={on || undefined}
                          onClick={async () => {
                            if (await lib.switchTo(m.id)) setOpen(false)
                            else flash('That session is open in another tab.')
                          }}>
                          <div className="truncate text-sm font-semibold">{displayName(m)}</div>
                          <div className="text-[11px] text-zinc-500">
                            {m.turnCount} turn{m.turnCount === 1 ? '' : 's'} · {ago(m.updatedAt)}{on ? ' · open here' : away ? ' · open in another tab' : ''}
                          </div>
                        </button>
                        <button className={icon} title="Rename" aria-label={`Rename ${displayName(m)}`} onClick={() => setEditing(m.id)}>✎</button>
                        <button className={icon} title="Download this session" aria-label={`Download ${displayName(m)}`} onClick={() => void downloadOne(m)}>↓</button>
                        <button className={icon} title="Delete" aria-label={`Delete ${displayName(m)}`} disabled={busy && on || away} onClick={() => void remove(m)}>✕</button>
                      </>
                    )}
                  </li>
                )
              })}
            </ul>

            <div className="grid gap-1.5 border-t border-zinc-200 pt-3 dark:border-zinc-800">
              <div className="text-xs font-semibold text-zinc-600 dark:text-zinc-400">Recorded examples, no API key needed</div>
              <div className="flex flex-wrap gap-1.5">
                {PRESETS.filter((p) => p.sample).map((p) => (
                  <button key={p.id} className="btn-outline px-2.5 py-1.5 text-xs" disabled={busy} title={p.summary}
                    onClick={() => { onExample(p); setOpen(false) }}>{p.level} · {p.name}</button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap gap-2 border-t border-zinc-200 pt-3 dark:border-zinc-800">
              <button className="btn-outline px-2.5 py-1.5 text-xs" onClick={() => void downloadAll()} title="Every session in one JSON file. Your API key is never included.">Download all</button>
              <OpenFile label="Open file" className="btn-outline px-2.5 py-1.5 text-xs" onText={async (t) => {
                try {
                  const { sessions: n, codeHooks } = await lib.importText(t)
                  const code = codeHooks ? ` ${codeHooks} JavaScript hook${codeHooks === 1 ? ' is' : 's are'} switched off until you read the code and switch ${codeHooks === 1 ? 'it' : 'them'} on (Architecture tab).` : ''
                  if (n === 1 && !code) setOpen(false)
                  else if (n === 1) alert(`Opened.${code}`)
                  else flash(`Added ${n} sessions to the list.${code}`)
                } catch (e) { flash(e instanceof Error ? e.message : String(e)) }
              }} />
              <button className="btn-outline ml-auto px-2.5 py-1.5 text-xs text-red-700 dark:text-red-400" disabled={busy} onClick={() => void removeAll()}>Delete all</button>
            </div>
            <label className="flex items-start gap-2 text-xs text-zinc-600 dark:text-zinc-400">
              <input type="checkbox" className="mt-0.5" checked={lib.keep} onChange={(e) => void toggleKeep(e.target.checked)} />
              <span>Keep sessions on this device, so they survive closing the tab. Untick on shared computers. API keys are never saved in sessions.</span>
            </label>
          </div>
        </>
      )}
    </div>
  )
}
