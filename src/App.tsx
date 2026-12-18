import { useState } from 'react'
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

  const ready = !!conn.s.apiKey && !!conn.s.model
  const last = session.turns.at(-1)
  const current = session.turns.find((t) => t.id === selected) ?? last ?? null

  const select = (id: number) => {
    if (selected === id && open) setOpen(false)
    else { setSelected(id); setOpen(true) }
  }

  return (
    <div className="mx-auto flex h-screen max-w-[110rem] flex-col gap-4 px-6 py-6">
      <header className="flex items-center justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold">Agent context explorer</h1>
          <p className="text-sm text-zinc-500">See exactly what is sent to the model, API call by API call.</p>
        </div>
        <div className="flex items-center gap-3">
          <nav className="flex rounded-xl bg-zinc-100 p-1 dark:bg-zinc-800" role="tablist">
            {([['chat', 'Conversation'], ['arch', 'Architecture']] as const).map(([id, label]) => (
              <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
                className={`rounded-lg px-4 py-1.5 text-sm font-semibold ${tab === id ? 'bg-white shadow-sm dark:bg-zinc-950' : 'text-zinc-600 dark:text-zinc-400'}`}>{label}</button>
            ))}
          </nav>
          <button className="btn-outline" title="Download the setup, the turns and every API call as a JSON file. Your API key is never included."
            onClick={() => { const { turns, history } = session.snapshot(); download(sessionFileName('session'), buildSession({ setup: arch.nodes, turns, history, connection: { presetId: conn.s.presetId, protocol: conn.s.protocol, baseUrl: conn.s.baseUrl, model: conn.s.model } }, [conn.s.apiKey])) }}>
            Save session
          </button>
          <OpenFile label="Open session" onText={(t) => {
            try {
              const f = parseSession(t)
              arch.replace(f.setup); session.load(f.turns, f.history)
              setSelected(null); setOpen(false); setTab('chat')
            } catch (e) { alert(e instanceof Error ? e.message : String(e)) }
          }} />
          <button type="button" onClick={() => openSettings('connection')}
            title={ready ? 'Connection settings' : 'Add an API key to start'}
            className={`flex max-w-64 items-center gap-2 rounded-full border px-3 py-1.5 text-sm font-medium ${ready
              ? 'border-zinc-200 bg-white hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:hover:bg-zinc-800'
              : 'border-red-300 bg-red-50 text-red-700 hover:bg-red-100 dark:border-red-800 dark:bg-red-950/50 dark:text-red-300'}`}>
            <span className={`h-2 w-2 shrink-0 rounded-full ${ready ? 'bg-emerald-500' : 'bg-red-500'}`} />
            <span className="truncate">{ready ? `${PRESETS.find((p) => p.id === conn.s.presetId)?.label.replace(/ \(.*\)$/, '') ?? 'Custom'} · ${conn.s.model}` : 'No API key'}</span>
          </button>
          <button type="button" className="btn-outline px-2.5" aria-label="Settings" title="Settings" onClick={() => openSettings(section)}>
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <circle cx="12" cy="12" r="3" />
              <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
            </svg>
          </button>
        </div>
      </header>

      <div hidden={tab !== 'chat'} className="flex min-h-0 flex-1 gap-4">
        <ChatPanel turns={session.turns} busy={session.busy} pending={session.pending} onStop={session.stop} selected={open ? current?.id ?? null : null} ready={ready}
          onSend={session.send} onSelect={select} />
        {open && current && (
          <>
            <ResizeHandle label="Resize the context inspector" width={inspectorW.width} onResize={inspectorW.setWidth} onReset={inspectorW.reset} />
            <Inspector key={current.id} turn={current} width={inspectorW.width} onClose={() => setOpen(false)} />
          </>
        )}
        <ResizeHandle label="Resize the turn list" width={railW.width} onResize={railW.setWidth} onReset={railW.reset} />
        <TurnRail turns={session.turns} selected={current?.id ?? null} inspectorOpen={open} width={railW.width}
          onSelect={select} onReset={() => { session.reset(); setSelected(null); setOpen(false) }} />
      </div>
      {tab === 'arch' && <div className="min-h-0 flex-1"><ArchitectureTab arch={arch} turn={open ? current : null} onClearTurn={() => setOpen(false)} /></div>}
      <SettingsPanel open={settingsOpen} section={section} onSection={setSection} onClose={() => setSettingsOpen(false)} conn={conn} look={look} />
    </div>
  )
}
