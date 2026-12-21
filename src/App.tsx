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
import { ArchitecturesMenu } from './features/architecture/ArchitecturesMenu'
import { useSavedArchitectures } from './features/architecture/useSavedArchitectures'
import { LessonNotes } from './features/sessions/LessonNotes'
import { SessionsMenu } from './features/sessions/SessionsMenu'
import { PRESETS as ARCH_PRESETS, type Preset } from './engine/samples/presets'
import { replaySample } from './engine/samples/replay'
import { tidy } from './engine/setup/derive'
import { useLibrary } from './features/sessions/useLibrary'
import { Home } from './features/home/Home'
import { Logo } from './shared/Logo'
import { ResizeHandle } from './shared/ResizeHandle'
import { usePanelWidth } from './shared/usePanelWidth'
import { useBreakpoint } from './shared/useBreakpoint'

type Tab = 'chat' | 'arch'
const SEEN_HOME = 'ace-seen-home'

export default function App() {
  const [tab, setTab] = useState<Tab>('chat')
  const conn = useConnection()
  const look = useAppearance()
  // The front page shows on the first visit, and again from the title or the Guide button.
  const [home, setHome] = useState(() => { try { return !localStorage.getItem(SEEN_HOME) } catch { return false } })
  // Settings open by themselves when the app opens with no key yet (not over the front page).
  const [settingsOpen, setSettingsOpen] = useState(() => !conn.s.apiKey && !home)
  const [section, setSection] = useState<SettingsSection>('connection')
  const openSettings = (s: SettingsSection) => { setSection(s); setSettingsOpen(true) }
  const arch = useArchitecture()
  const session = useSession(conn.s, arch.nodes)
  const [selected, setSelected] = useState<number | null>(null)
  const [open, setOpen] = useState(false)
  const lib = useLibrary({
    secrets: [conn.s.apiKey],
    current: () => ({ setup: arch.nodes, ...session.snapshot(), connection: { presetId: conn.s.presetId, protocol: conn.s.protocol, baseUrl: conn.s.baseUrl, model: conn.s.model } }),
    onOpen: (s) => { arch.replace(s.setup); session.load(s.turns, s.history, s.memories); setSelected(null); setOpen(false) },
  })
  // Save the open session shortly after the architecture or the conversation changes.
  const { scheduleSave } = lib
  useEffect(() => { scheduleSave() }, [arch.nodes, session.turns, scheduleSave])
  const newSession = () => { void lib.create(arch.nodes) }
  const saved = useSavedArchitectures()
  const openExample = async (p: Preset) => {
    if (!p.sample) return
    try {
      const setup = tidy(p.graph())
      const { turns, history, memories } = await replaySample(setup, p.sample)
      await lib.addSession({ name: `Example · ${p.level} · ${p.name}`, setup, turns, history, memories, presetId: p.id, example: true })
      setTab('chat')
    } catch (e) { alert(`The example could not be opened: ${(e as Error).message}`) }
  }
  const leaveHome = () => {
    setHome(false)
    try { localStorage.setItem(SEEN_HOME, '1') } catch { /* private mode: show it again next time */ }
    window.scrollTo(0, 0)
  }
  const goHome = () => { setOpen(false); setSettingsOpen(false); setHome(true); window.scrollTo(0, 0) }
  const preset = ARCH_PRESETS.find((p) => p.id === lib.activeMeta?.presetId) ?? null
  const inspectorW = usePanelWidth('ace-w-inspector', 520, 320, 1000)
  const railW = usePanelWidth('ace-w-rail', 176, 130, 420)

  const bp = useBreakpoint()
  const wide = bp === 'desktop'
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

  if (home) return (
    <Home
      onOpenApp={() => { leaveHome(); if (!conn.s.apiKey) openSettings('connection') }}
      onExample={(p) => { leaveHome(); void openExample(p) }}
      onUse={(p) => { leaveHome(); void lib.useArchitecture(tidy(p.graph()), { name: p.name, presetId: p.id }); setTab('arch') }}
      onSettings={() => { leaveHome(); openSettings('connection') }}
    />
  )

  return (
    <div className="mx-auto flex h-dvh max-w-[110rem] flex-col gap-3 px-3 py-3 sm:px-4 md:gap-4 md:px-6 md:py-6">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2 md:flex-nowrap">
        <div className="min-w-0 flex-1">
          <h1 className="font-display text-lg font-bold sm:text-2xl">
            <button type="button" onClick={goHome} title="Back to the front page" className="flex max-w-full items-center gap-2 rounded-md text-left hover:text-indigo-700 sm:gap-2.5 dark:hover:text-indigo-300">
              <Logo size={28} className="sm:h-8 sm:w-8" /><span className="truncate">Agent context explorer</span>
            </button>
          </h1>
          <p className="hidden pl-[42px] text-sm text-zinc-500 xl:block">See exactly what is sent to the model, API call by API call.</p>
        </div>
        <div className="flex shrink-0 items-center gap-2 md:order-last">
          <button type="button" className="btn-outline flex items-center gap-1.5 px-2.5" onClick={goHome} title="Front page and guide" aria-label="Guide">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <circle cx="12" cy="12" r="10" /><path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3" /><path d="M12 17h.01" />
            </svg>
            <span className="hidden lg:inline">Guide</span>
          </button>
          <SessionsMenu lib={lib} busy={session.busy} onNew={newSession} onExample={(p) => void openExample(p)} />
          <button type="button" onClick={() => openSettings('connection')}
            title={ready ? 'Connection settings' : 'Add an API key to start'}
            className={`flex max-w-40 items-center gap-2 rounded-full border px-3 py-2.5 sm:py-1.5 text-sm font-medium sm:max-w-64 ${ready
              ? 'border-zinc-200 bg-white hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:hover:bg-zinc-800'
              : 'border-red-300 bg-red-50 text-red-700 hover:bg-red-100 dark:border-red-800 dark:bg-red-950/50 dark:text-red-300'}`}>
            <span className={`h-2 w-2 shrink-0 rounded-full ${ready ? 'bg-emerald-500' : 'bg-red-500'}`} />
            <span className="sr-only sm:not-sr-only sm:truncate">{ready ? `${PRESETS.find((p) => p.id === conn.s.presetId)?.label.replace(/ \(.*\)$/, '') ?? 'Custom'} · ${conn.s.model}` : 'No API key'}</span>
          </button>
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
          onSelect={select} onReset={newSession} />}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-3">
        {preset && <LessonNotes key={lib.activeId} preset={preset} example={!!lib.activeMeta?.example} onArchitecture={() => setTab('arch')} />}
        <ChatPanel turns={session.turns} busy={session.busy} pending={session.pending} onStop={session.stop} selected={open ? current?.id ?? null : null} ready={ready}
          onSend={session.send} onSelect={select} placeholder={(arch.nodes.filter((n) => n.kind === 'step').length > 1 || arch.nodes.some((n) => n.kind === 'router' || n.kind === 'fork')) ? 'Message the workflow' : undefined} />
        </div>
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
              onSelect={select} onReset={newSession} />
          </>
        )}
      </div>
      {tab === 'arch' && <div className="min-h-0 flex-1"><ArchitectureTab arch={arch} turn={open ? current : null} onClearTurn={() => setOpen(false)} conn={conn.s}
        library={<ArchitecturesMenu saved={saved} current={arch.nodes} busy={session.busy}
          onUse={(setup, name, presetId) => { void lib.useArchitecture(setup, { name, presetId }) }} onExample={(p) => void openExample(p)} />} /></div>}
      <SettingsPanel open={settingsOpen} section={section} onSection={setSection} onClose={() => setSettingsOpen(false)} conn={conn} look={look} />
    </div>
  )
}
