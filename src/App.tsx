import { useState } from 'react'
import { ChatPanel } from './features/chat/ChatPanel'
import { useSession } from './features/chat/useSession'
import { ConnectionsPage } from './features/connections/ConnectionsPage'
import { useConnection } from './features/connections/useConnection'
import { Inspector } from './features/inspector/Inspector'
import { ThemeToggle } from './features/settings/ThemeToggle'
import { TurnRail } from './features/turns/TurnRail'

type Tab = 'chat' | 'connection'

export default function App() {
  const [tab, setTab] = useState<Tab>('chat')
  const conn = useConnection()
  const session = useSession(conn.s)
  const [selected, setSelected] = useState<number | null>(null)
  const [open, setOpen] = useState(false)

  const ready = !!conn.s.apiKey && !!conn.s.model
  const last = session.turns.at(-1)
  const current = session.turns.find((t) => t.id === selected) ?? last ?? null

  const select = (id: number) => {
    if (selected === id && open) setOpen(false)
    else { setSelected(id); setOpen(true) }
  }
  const send = async (text: string) => { await session.send(text); setOpen(true); setSelected(null) }

  return (
    <div className="mx-auto flex h-screen max-w-[110rem] flex-col gap-4 px-6 py-6">
      <header className="flex items-center justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold">Agent context explorer</h1>
          <p className="text-sm text-zinc-500">See exactly what is sent to the model, API call by API call.</p>
        </div>
        <div className="flex items-center gap-3">
          <nav className="flex rounded-xl bg-zinc-100 p-1 dark:bg-zinc-800" role="tablist">
            {([['chat', 'Conversation'], ['connection', 'Connection']] as const).map(([id, label]) => (
              <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
                className={`rounded-lg px-4 py-1.5 text-sm font-semibold ${tab === id ? 'bg-white shadow-sm dark:bg-zinc-950' : 'text-zinc-600 dark:text-zinc-400'}`}>{label}</button>
            ))}
          </nav>
          <ThemeToggle />
        </div>
      </header>

      <div hidden={tab !== 'chat'} className="flex min-h-0 flex-1 gap-4">
        <ChatPanel turns={session.turns} busy={session.busy} selected={current?.id ?? null} ready={ready}
          onSend={send} onSelect={select} />
        {open && current && <Inspector key={current.id} turn={current} onClose={() => setOpen(false)} />}
        <TurnRail turns={session.turns} selected={current?.id ?? null} inspectorOpen={open}
          onSelect={select} onReset={() => { session.reset(); setSelected(null); setOpen(false) }} />
      </div>
      <div hidden={tab !== 'connection'} className="min-h-0 flex-1 overflow-y-auto">
        <ConnectionsPage conn={conn} />
      </div>
    </div>
  )
}
