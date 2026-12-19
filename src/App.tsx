import { useEffect, useState } from 'react'
import { ArchitectureTab } from './features/architecture/ArchitectureTab'
import { useArchitecture } from './features/architecture/useArchitecture'
import { ChatPanel } from './features/chat/ChatPanel'
import { useSession } from './features/chat/useSession'
import { useConnection } from './features/connections/useConnection'
import { Inspector } from './features/inspector/Inspector'
import { useAppearance } from './features/settings/appearance'
import { SettingsPanel, type SettingsSection } from './features/settings/SettingsPanel'
import { PRESETS } from './engine/providers'
import { TurnRail } from './features/turns/TurnRail'
import { buildSession, download, parseSession, sessionFileName } from './engine/session/io'
import { OpenFile } from './shared/OpenFile'
import { ResizeHandle } from './shared/ResizeHandle'
import { usePanelWidth } from './shared/usePanelWidth'
import { useBreakpoint } from './shared/useBreakpoint'

type Tab = 'chat' | 'arch'

export default function App() {
  const [tab, setTab] = useState<Tab>('chat')
  const conn = useConnection()
  const look = useAppearance()
  // Settings open by themselves on the first visit, when there is no key yet.
  const [settingsOpen, setSettingsOpen] = useState(() => !conn.s.apiKey)
  const [section, setSection] = useState<SettingsSection>('connection')
  const openSettings = (s: SettingsSection) => { setSection(s); setSettingsOpen(true) }
  const arch = useArchitecture()
  const session = useSession(conn.s, arch.nodes)
  const [selected, setSelected] = useState<number | null>(null)
  const [open, setOpen] = useState(false)
  const inspectorW = usePanelWidth('ace-w-inspector', 520, 320, 1000)
  const railW = usePanelWidth('ace-w-rail', 176, 130, 420)

  const bp = useBreakpoint()
  const wide = bp === 'desktop'
  const [menu, setMenu] = useState(false)
  // On phones and tablets the inspector covers the chat, so Esc closes it.
  useEffect(() => {
    if (wide || !open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !settingsOpen) setOpen(false) }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [wide, open, settingsOpen])
  const ready = !!conn.s.apiKey && !!conn.s.model
  const last = session.turns.at(-1)
  const current = session.turns.find((t) => t.id === selected) ?? last ?? null

  const select = (id: number) => {
    if (selected === id && open) setOpen(false)
    else { setSelected(id); setOpen(true) }
  }

  const sessionButtons = (
    <>
      <button className="btn-outline text-left" title="Download the setup, the turns and every API call as a JSON file. Your API key is never included."
        onClick={() => { const { turns, history } = session.snapshot(); download(sessionFileName('session'), buildSession({ setup: arch.nodes, turns, history, connection: { presetId: conn.s.presetId, protocol: conn.s.protocol, baseUrl: conn.s.baseUrl, model: conn.s.model } }, [conn.s.apiKey])) }}>
        Save session
      </button>
      <OpenFile label="Open session" className="btn-outline text-left" onText={(t) => {
        try {
          const f = parseSession(t)
          arch.replace(f.setup); session.load(f.turns, f.history)
          setSelected(null); setOpen(false); setTab('chat')
        } catch (e) { alert(e instanceof Error ? e.message : String(e)) }
      }} />
    </>
  )

  return (
    <div className="mx-auto flex h-dvh max-w-[110rem] flex-col gap-3 px-3 py-3 sm:px-4 md:gap-4 md:px-6 md:py-6">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2 md:flex-nowrap">
        <div className="min-w-0 flex-1">
          <h1 className="truncate font-display text-lg font-bold sm:text-2xl">Agent context explorer</h1>
          <p className="hidden text-sm text-zinc-500 xl:block">See exactly what is sent to the model, API call by API call.</p>
        </div>
        <div className="flex shrink-0 items-center gap-2 md:order-last">
          <div className="hidden items-center gap-2 lg:flex">{sessionButtons}</div>
          <button type="button" onClick={() => openSettings('connection')}
            title={ready ? 'Connection settings' : 'Add an API key to start'}
            className={`flex max-w-40 items-center gap-2 rounded-full border px-3 py-2.5 sm:py-1.5 text-sm font-medium sm:max-w-64 ${ready
              ? 'border-zinc-200 bg-white hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:hover:bg-zinc-800'
              : 'border-red-300 bg-red-50 text-red-700 hover:bg-red-100 dark:border-red-800 dark:bg-red-950/50 dark:text-red-300'}`}>
            <span className={`h-2 w-2 shrink-0 rounded-full ${ready ? 'bg-emerald-500' : 'bg-red-500'}`} />
            <span className="sr-only sm:not-sr-only sm:truncate">{ready ? `${PRESETS.find((p) => p.id === conn.s.presetId)?.label.replace(/ \(.*\)$/, '') ?? 'Custom'} · ${conn.s.model}` : 'No API key'}</span>
          </button>
          <div className="relative lg:hidden">
            <button type="button" className="btn-outline px-2.5" aria-label="More actions" aria-expanded={menu} aria-haspopup="menu" onClick={() => setMenu((m) => !m)}>⋯</button>
            {menu && (
              <>
                <div className="fixed inset-0 z-30" onClick={() => setMenu(false)} aria-hidden />
                <div role="menu" className="card absolute right-0 z-40 mt-2 grid w-48 gap-1 p-2" onClick={() => setMenu(false)}>{sessionButtons}</div>
              </>
            )}
          </div>
          <button type="button" className="btn-outline px-2.5" aria-label="Settings" title="Settings" onClick={() => openSettings(section)}>
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <circle cx="12" cy="12" r="3" />
              <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
            </svg>
          </button>
        </div>
        <nav className="flex w-full shrink-0 rounded-xl bg-zinc-100 p-1 md:w-auto dark:bg-zinc-800" role="tablist">
          {([['chat', 'Conversation'], ['arch', 'Architecture']] as const).map(([id, label]) => (
            <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
              className={`flex-1 rounded-lg px-4 py-1.5 text-sm font-semibold md:flex-none ${tab === id ? 'bg-white shadow-sm dark:bg-zinc-950' : 'text-zinc-600 dark:text-zinc-400'}`}>{label}</button>
          ))}
        </nav>
      </header>

      <div hidden={tab !== 'chat'} className={`min-h-0 flex-1 gap-3 md:gap-4 ${wide ? 'flex' : 'flex flex-col'}`}>
        {!wide && <TurnRail turns={session.turns} selected={current?.id ?? null} inspectorOpen={open}
          onSelect={select} onReset={() => { session.reset(); setSelected(null); setOpen(false) }} />}
        <ChatPanel turns={session.turns} busy={session.busy} pending={session.pending} onStop={session.stop} selected={open ? current?.id ?? null : null} ready={ready}
          onSend={session.send} onSelect={select} />
        {open && current && (wide
          ? (
            <>
              <ResizeHandle label="Resize the context inspector" width={inspectorW.width} onResize={inspectorW.setWidth} onReset={inspectorW.reset} />
              <Inspector key={current.id} turn={current} width={inspectorW.width} onClose={() => setOpen(false)} />
            </>
          )
          : (
            // Phones and tablets: the inspector slides over the chat (full screen on a phone).
            <div className="fixed inset-0 z-40 flex justify-end">
              <div className="absolute inset-0 hidden bg-black/30 sm:block" onClick={() => setOpen(false)} aria-hidden />
              <div className="relative h-full w-full sm:w-[min(640px,92vw)] sm:p-3">
                <Inspector key={current.id} turn={current} onClose={() => setOpen(false)} />
              </div>
            </div>
          ))}
        {wide && (
          <>
            <ResizeHandle label="Resize the turn list" width={railW.width} onResize={railW.setWidth} onReset={railW.reset} />
            <TurnRail turns={session.turns} selected={current?.id ?? null} inspectorOpen={open} width={railW.width}
              onSelect={select} onReset={() => { session.reset(); setSelected(null); setOpen(false) }} />
          </>
        )}
      </div>
      {tab === 'arch' && <div className="min-h-0 flex-1"><ArchitectureTab arch={arch} turn={open ? current : null} onClearTurn={() => setOpen(false)} /></div>}
      <SettingsPanel open={settingsOpen} section={section} onSection={setSection} onClose={() => setSettingsOpen(false)} conn={conn} look={look} />
    </div>
  )
}
