import { useEffect, useRef } from 'react'
import { ConnectionsPage, GenerationSettings } from '../connections/ConnectionsPage'
import type { useConnection } from '../connections/useConnection'
import { ACCENTS, type Appearance } from './appearance'

export type SettingsSection = 'connection' | 'generation' | 'appearance'

const SECTIONS: [SettingsSection, string][] = [['connection', 'Connection'], ['generation', 'Generation'], ['appearance', 'Appearance']]

/** A row of choices that look like one control, as in the theme and text size pickers. */
function Segmented<T extends string>({ value, options, onChange, label }: {
  value: T; options: [T, React.ReactNode, string?][]; onChange: (v: T) => void; label: string
}) {
  return (
    <div className="inline-flex w-fit rounded-xl bg-zinc-100 p-1 dark:bg-zinc-800" role="radiogroup" aria-label={label}>
      {options.map(([v, content, aria]) => (
        <button key={v} type="button" role="radio" aria-checked={value === v} aria-label={aria} onClick={() => onChange(v)}
          className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${value === v ? 'bg-white shadow-sm dark:bg-zinc-950' : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'}`}>
          {content}
        </button>
      ))}
    </div>
  )
}

function AppearanceSettings({ look }: { look: Appearance }) {
  return (
    <div className="grid gap-6">
      <div className="grid gap-2">
        <div className="label">Theme</div>
        <Segmented label="Theme" value={look.theme} onChange={look.setTheme}
          options={[['light', 'Light'], ['dark', 'Dark'], ['auto', 'Auto', 'Auto: follow this computer']]} />
        <p className="text-xs text-zinc-500">Auto follows your computer's light or dark setting.</p>
      </div>
      <div className="grid gap-2">
        <div className="label">Accent colour</div>
        <div className="flex gap-2" role="radiogroup" aria-label="Accent colour">
          {ACCENTS.map((a) => (
            <button key={a.id} type="button" role="radio" aria-checked={look.accent === a.id} aria-label={a.label} title={a.label}
              onClick={() => look.setAccent(a.id)}
              className={`grid h-10 w-10 place-items-center rounded-xl border ${look.accent === a.id ? 'border-zinc-900 dark:border-zinc-100' : 'border-zinc-200 dark:border-zinc-700'}`}>
              <span className="h-5 w-5 rounded-full" style={{ background: a.hex }} />
            </button>
          ))}
        </div>
        <p className="text-xs text-zinc-500">Used for highlights: the selected turn, the parts of the diagram it used, and new items in the inspector.</p>
      </div>
      <div className="grid gap-2">
        <div className="label">Text size</div>
        <Segmented label="Text size" value={look.size} onChange={look.setSize}
          options={[['small', <span style={{ fontSize: 12 }}>A</span>, 'Small text'], ['medium', <span style={{ fontSize: 15 }}>A</span>, 'Medium text'], ['large', <span style={{ fontSize: 19 }}>A</span>, 'Large text']]} />
        <p className="text-xs text-zinc-500">Code and JSON keep a fixed size so they stay compact.</p>
      </div>
    </div>
  )
}

/** Settings slide in from the right. Esc or the backdrop closes them; keyboard focus stays inside while open. */
export function SettingsPanel({ open, section, onSection, onClose, conn, look }: {
  open: boolean; section: SettingsSection; onSection: (s: SettingsSection) => void; onClose: () => void
  conn: ReturnType<typeof useConnection>; look: Appearance
}) {
  const panel = useRef<HTMLDivElement>(null)
  const returnTo = useRef<HTMLElement | null>(null)
  // Kept in a ref so a new onClose on every render does not re-run the effect (which would move focus).
  const close = useRef(onClose)
  close.current = onClose

  useEffect(() => {
    if (!open) return
    returnTo.current = document.activeElement as HTMLElement | null
    panel.current?.querySelector<HTMLElement>('[data-autofocus]')?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); close.current(); return }
      if (e.key !== 'Tab' || !panel.current) return
      const items = [...panel.current.querySelectorAll<HTMLElement>('button, input, select, textarea, summary, a[href], [tabindex]:not([tabindex="-1"])')]
        .filter((el) => !el.hasAttribute('disabled') && el.offsetParent !== null)
      if (!items.length) return
      const first = items[0], last = items[items.length - 1]
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus() }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
    }
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('keydown', onKey); returnTo.current?.focus?.() }
  }, [open])

  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="absolute inset-0 bg-black/30 backdrop-blur-[1px]" onClick={onClose} aria-hidden />
      <div ref={panel} role="dialog" aria-modal="true" aria-labelledby="settings-title"
        className="relative flex h-full w-full max-w-[640px] flex-col border-l border-zinc-200 bg-white shadow-2xl dark:border-zinc-800 dark:bg-zinc-900">
        <div className="flex items-center justify-between border-b border-zinc-100 px-5 py-4 dark:border-zinc-800">
          <h2 id="settings-title" className="font-display text-lg font-bold">Settings</h2>
          <button className="btn-outline px-2 py-1" aria-label="Close settings" onClick={onClose} data-autofocus>✕</button>
        </div>
        <nav className="flex gap-1 border-b border-zinc-100 px-5 py-2 dark:border-zinc-800" role="tablist">
          {SECTIONS.map(([id, label]) => (
            <button key={id} role="tab" aria-selected={section === id} onClick={() => onSection(id)}
              className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${section === id ? 'bg-zinc-100 dark:bg-zinc-800' : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'}`}>
              {label}
            </button>
          ))}
        </nav>
        <div className="flex-1 overflow-y-auto p-5">
          {section === 'connection' && <ConnectionsPage conn={conn} />}
          {section === 'generation' && <GenerationSettings conn={conn} />}
          {section === 'appearance' && <AppearanceSettings look={look} />}
        </div>
      </div>
    </div>
  )
}
