import { useEffect, useRef, useState } from 'react'
import { quarantineCode } from '../../engine/agents/rules'
import { BLANKS, PRESETS, type Preset } from '../../engine/samples/presets'
import { buildSession, download, parseSession, sessionFileName } from '../../engine/session/io'
import { tidy } from '../../engine/setup/derive'
import type { GNode } from '../../engine/setup/types'
import { OpenFile } from '../../shared/OpenFile'
import type { SavedArchitectures } from './useSavedArchitectures'

interface Props {
  saved: SavedArchitectures
  current: GNode[]
  /** A turn is running. */
  busy: boolean
  /** Uses an architecture: in the open session if it is still empty, otherwise in a new one. */
  onUse: (setup: GNode[], name: string, presetId?: string) => void
  /** Opens a built-in architecture's recorded example as a new session. */
  onExample: (p: Preset) => void
}

const fileSafe = (name: string) => name.replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).toLowerCase()

export function ArchitecturesMenu({ saved, current, busy, onUse, onExample }: Props) {
  const [open, setOpen] = useState(false)
  const [naming, setNaming] = useState<string | null>(null) // 'new' or an id being renamed
  const [note, setNote] = useState<string | null>(null)
  const button = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !naming) { e.stopPropagation(); setOpen(false); button.current?.focus() } }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [open, naming])

  const use = (setup: GNode[], name: string, presetId?: string) => { onUse(setup, name, presetId); setOpen(false) }
  const icon = 'shrink-0 rounded-md px-1.5 py-1 text-xs text-zinc-500 hover:bg-zinc-200 hover:text-zinc-900 disabled:opacity-30 dark:hover:bg-zinc-700 dark:hover:text-zinc-100'

  return (
    <div className="relative">
      <button ref={button} type="button" className={open ? 'btn' : 'btn-outline'} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        Architectures
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} aria-hidden />
          <div role="dialog" aria-label="Architectures"
            className="card fixed inset-x-3 top-20 z-40 flex max-h-[80dvh] flex-col gap-3 overflow-y-auto p-3 md:absolute md:inset-x-auto md:top-auto md:left-0 md:mt-2 md:w-[30rem]">
            {busy && <p className="text-xs text-zinc-500">Wait for the turn to finish before changing the architecture.</p>}
            {note && <p role="status" className="rounded-lg bg-zinc-100 px-3 py-2 text-xs dark:bg-zinc-800">{note}</p>}

            <div className="label">Start from scratch</div>
            <div className="grid gap-2 sm:grid-cols-2">
              {BLANKS.map((b) => (
                <button key={b.id} type="button" disabled={busy} onClick={() => use(b.graph(), b.name)}
                  className="rounded-xl border border-dashed border-zinc-300 p-3 text-left hover:border-indigo-400 hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-700 dark:hover:bg-zinc-800/60">
                  <span className="block font-semibold">{b.name}</span>
                  <span className="mt-1 block text-xs text-zinc-600 dark:text-zinc-400">{b.summary}</span>
                </button>
              ))}
            </div>

            <div className="label mt-1">Built in: a path from simple to advanced</div>
            <ul className="space-y-2">
              {PRESETS.map((p) => (
                <li key={p.id} className="rounded-xl border border-zinc-200 p-3 dark:border-zinc-800">
                  <div className="flex flex-wrap items-baseline gap-x-2">
                    <span className="text-[11px] font-bold uppercase tracking-[.08em] text-indigo-600 dark:text-indigo-400">{p.level}</span>
                    <span className="font-semibold">{p.name}</span>
                  </div>
                  <p className="mt-1 text-xs text-zinc-600 dark:text-zinc-400">{p.summary}</p>
                  {p.caution && <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">{p.caution}</p>}
                  <details className="mt-1 text-xs">
                    <summary className="cursor-pointer py-1 font-semibold text-zinc-700 dark:text-zinc-300">What to look for</summary>
                    <ul className="mt-1 list-disc space-y-1 pl-5 text-zinc-600 dark:text-zinc-400">{p.lookFor.map((l) => <li key={l}>{l}</li>)}</ul>
                  </details>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button className="btn-outline px-2.5 py-1.5 text-xs" disabled={busy} onClick={() => use(tidy(p.graph()), `${p.level} · ${p.name}`, p.id)}>Use this architecture</button>
                    {p.sample && <button className="btn-outline px-2.5 py-1.5 text-xs" disabled={busy} onClick={() => { onExample(p); setOpen(false) }}
                      title="A recorded conversation you can inspect without an API key">Open the example (no key)</button>}
                  </div>
                </li>
              ))}
            </ul>

            <div className="label mt-1">Yours, saved in this browser</div>
            {saved.error && <p className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700 dark:bg-red-950/50 dark:text-red-300">{saved.error}</p>}
            {saved.list.length === 0 && naming !== 'new' && <p className="text-xs text-zinc-500">None yet. Save the one on the canvas to come back to it later.</p>}
            <ul className="space-y-1">
              {saved.list.map((a) => (
                <li key={a.id} className="flex items-center gap-1 rounded-lg px-2 py-1.5 hover:bg-zinc-50 dark:hover:bg-zinc-800">
                  {naming === a.id ? (
                    <NameForm initial={a.name} onDone={(v) => { if (v !== null) saved.rename(a.id, v); setNaming(null) }} />
                  ) : (
                    <>
                      <button className="min-w-0 flex-1 text-left disabled:opacity-40" disabled={busy} onClick={() => use(a.setup, a.name)}>
                        <div className="truncate text-sm font-semibold">{a.name}</div>
                        <div className="text-[11px] text-zinc-500">{a.setup.filter((n) => n.kind !== 'user').length} parts · saved {new Date(a.savedAt).toLocaleString()}</div>
                      </button>
                      <button className={icon} title="Save the canvas over this one" aria-label={`Save the canvas over ${a.name}`}
                        onClick={() => { if (window.confirm(`Replace "${a.name}" with the architecture on the canvas?`)) { saved.overwrite(a.id, current); setNote(`Saved over "${a.name}".`) } }}>⤓</button>
                      <button className={icon} title="Rename" aria-label={`Rename ${a.name}`} onClick={() => setNaming(a.id)}>✎</button>
                      <button className={icon} title="Download" aria-label={`Download ${a.name}`}
                        onClick={() => download(sessionFileName('setup').replace('ace-setup-', `ace-setup-${fileSafe(a.name) || 'architecture'}-`), buildSession({ name: a.name, setup: a.setup, turns: [], history: [] }))}>↓</button>
                      <button className={icon} title="Delete" aria-label={`Delete ${a.name}`}
                        onClick={() => { if (window.confirm(`Delete "${a.name}"? Sessions that used it keep their own copy.`)) saved.remove(a.id) }}>✕</button>
                    </>
                  )}
                </li>
              ))}
              {naming === 'new' && (
                <li className="px-2 py-1.5"><NameForm initial="" placeholder="Name, e.g. Tutor with a calculator" onDone={(v) => {
                  setNaming(null)
                  if (v !== null) { const a = saved.save(v, current); setNote(`Saved "${a.name}".`) }
                }} /></li>
              )}
            </ul>

            <div className="flex flex-wrap gap-2 border-t border-zinc-200 pt-3 dark:border-zinc-800">
              <button className="btn px-2.5 py-1.5 text-xs" onClick={() => setNaming('new')}>Save the canvas…</button>
              <button className="btn-outline px-2.5 py-1.5 text-xs" onClick={() => download(sessionFileName('setup'), buildSession({ setup: current, turns: [], history: [] }))}>Download the canvas</button>
              <OpenFile label="Open file" className="btn-outline px-2.5 py-1.5 text-xs" onText={(t, fileName) => {
                try {
                  const f = parseSession(t)
                  const { nodes, count } = quarantineCode(f.setup)
                  const a = saved.save(f.name ?? fileName.replace(/\.json$/i, ''), nodes)
                  setNote(`Added "${a.name}" to your architectures.${count ? ` ${count} JavaScript hook${count === 1 ? ' is' : 's are'} switched off until you read the code and switch ${count === 1 ? 'it' : 'them'} on.` : ''}`)
                } catch (e) { setNote(e instanceof Error ? e.message : String(e)) }
              }} />
            </div>
          </div>
        </>
      )}
    </div>
  )
}

function NameForm({ initial, placeholder, onDone }: { initial: string; placeholder?: string; onDone: (v: string | null) => void }) {
  return (
    <form className="flex flex-1 gap-1" onSubmit={(e) => { e.preventDefault(); onDone(String(new FormData(e.currentTarget).get('name') ?? '')) }}>
      <input name="name" autoFocus defaultValue={initial} placeholder={placeholder} aria-label="Architecture name" className="field py-1"
        onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onDone(null) } }} />
      <button className="btn px-2.5 py-1 text-xs">Save</button>
    </form>
  )
}
