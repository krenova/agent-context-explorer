import { ConnectionsPage } from './features/connections/ConnectionsPage'

export default function App() {
  return (
    <div className="mx-auto max-w-5xl px-6 py-8">
      <header className="mb-6">
        <h1 className="font-display text-2xl font-bold">Agent context explorer</h1>
        <p className="text-sm text-zinc-500">Connection test. Runs entirely in your browser; your key is sent only to the provider you choose.</p>
      </header>
      <ConnectionsPage />
    </div>
  )
}
