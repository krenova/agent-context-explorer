import { useState } from 'react'
import { runLoop } from '../../engine/loop'
import { McpClient, type McpExchange, type McpTool } from '../../engine/mcp/client'
import { PRESETS, type CallRecord } from '../../engine/providers'
import { calculator } from '../../engine/tools/calculator'
import { useConnection } from './useConnection'

const MCP_PRESETS = [
  { label: 'Star Wars (swapi.build)', url: 'https://swapi.build/mcp' },
  { label: 'Weather (Open-Meteo via Pipeworx)', url: 'https://gateway.pipeworx.io/weather/mcp' },
]

const json = (v: unknown) => JSON.stringify(v, null, 2)

export function ConnectionsPage() {
  const { s, set, choosePreset } = useConnection()
  const preset = PRESETS.find((p) => p.id === s.presetId)
  const [busy, setBusy] = useState(false)
  const [calls, setCalls] = useState<CallRecord[]>([])
  const [summary, setSummary] = useState('')

  async function test(withTool: boolean) {
    setBusy(true); setCalls([]); setSummary('')
    try {
      const r = await runLoop({
        conn: { protocol: s.protocol, baseUrl: s.baseUrl, apiKey: s.apiKey },
        model: s.model,
        system: 'You are a connection test. Answer in one short sentence.',
        history: [],
        userText: withTool ? 'Use the calculator to work out (17.5 * 4) - 2^5, then give the answer.' : 'Say hello and name the model you are.',
        tools: withTool ? [calculator] : [],
        maxApiCalls: 4,
      })
      setCalls(r.calls)
      const last = r.calls.at(-1)
      setSummary(r.stoppedBy === 'done' ? `Connected. ${r.calls.length} API call(s). Answer: ${r.output}`
        : r.stoppedBy === 'limit' ? 'Stopped at the 4-call limit.'
        : `Failed: ${last?.error?.message ?? 'unknown error'}`)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="grid gap-6">
      <section className="card grid gap-4 p-5">
        <div className="label">Model provider</div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="grid gap-1 text-sm">Provider
            <select className="field" value={s.presetId} onChange={(e) => choosePreset(e.target.value)}>
              {PRESETS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
            </select>
          </label>
          <label className="grid gap-1 text-sm">Format
            <select className="field" value={s.protocol} onChange={(e) => set({ protocol: e.target.value as typeof s.protocol })}>
              <option value="openai-chat">OpenAI Chat Completions</option>
              <option value="anthropic-messages">Anthropic Messages</option>
            </select>
          </label>
          <label className="grid gap-1 text-sm">Base URL
            <input className="field font-mono" value={s.baseUrl} onChange={(e) => set({ baseUrl: e.target.value })} />
          </label>
          <label className="grid gap-1 text-sm">Model
            <input className="field font-mono" list="models" value={s.model} onChange={(e) => set({ model: e.target.value })} />
            <datalist id="models">{preset?.models.map((m) => <option key={m} value={m} />)}</datalist>
          </label>
          <label className="grid gap-1 text-sm sm:col-span-2">API key
            <input className="field font-mono" type="password" autoComplete="off" placeholder={preset?.keyHint}
              value={s.apiKey} onChange={(e) => set({ apiKey: e.target.value })} />
          </label>
        </div>
        <label className="flex items-center gap-2 text-sm text-zinc-600 dark:text-zinc-400">
          <input type="checkbox" checked={s.rememberKey} onChange={(e) => set({ rememberKey: e.target.checked })} />
          Remember the key on this device (otherwise it is forgotten when the tab closes)
        </label>
        {preset?.note && <p className="text-xs text-zinc-500">{preset.note}</p>}
        <div className="flex gap-2">
          <button className="btn" disabled={busy || !s.model} onClick={() => test(false)}>Test connection</button>
          <button className="btn-outline" disabled={busy || !s.model} onClick={() => test(true)}>Test tool call (calculator)</button>
        </div>
        {summary && <p className="text-sm" data-testid="summary">{summary}</p>}
        {calls.map((c, i) => <CallView key={i} n={i + 1} c={c} />)}
      </section>
      <McpSection />
    </div>
  )
}

function CallView({ n, c }: { n: number; c: CallRecord }) {
  return (
    <details className="rounded-xl border border-zinc-200 p-3 dark:border-zinc-800" open={n === 1}>
      <summary className="cursor-pointer text-sm font-semibold">
        API call {n} · {c.status ?? 'no response'}{c.durationMs != null ? ` · ${c.durationMs} ms` : ''}
        {c.response && ` · ${c.response.usage.inputTokens} in / ${c.response.usage.outputTokens} out · ${c.response.rawFinishReason}`}
        {c.error && ` · ${c.error.kind}`}
      </summary>
      <div className="mt-3 grid gap-3 md:grid-cols-2">
        <div><div className="label mb-1">Sent · POST {c.wire.url}</div><pre className="code">{json({ headers: c.wire.headers, body: c.wire.body })}</pre></div>
        <div><div className="label mb-1">Received</div><pre className="code">{c.error ? `${c.error.message}\n\n` : ''}{json(c.rawResponse ?? null)}</pre></div>
      </div>
    </details>
  )
}

function McpSection() {
  const [url, setUrl] = useState(MCP_PRESETS[0].url)
  const [client, setClient] = useState<McpClient | null>(null)
  const [tools, setTools] = useState<McpTool[]>([])
  const [tool, setTool] = useState('')
  const [args, setArgs] = useState('{}')
  const [log, setLog] = useState<McpExchange[]>([])
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)

  async function connect() {
    setBusy(true); setMsg(''); setTools([]); setLog([])
    const c = new McpClient(url)
    try {
      await c.connect()
      const t = await c.listTools()
      setClient(c); setTools(t); setTool(t[0]?.name ?? '')
      setMsg(`Connected. ${t.length} tool(s).`)
    } catch (e) {
      setClient(null); setMsg((e as Error).message)
    } finally {
      setLog([...c.log]); setBusy(false)
    }
  }
  async function call() {
    if (!client) return
    setBusy(true)
    try {
      const r = await client.callTool(tool, JSON.parse(args || '{}'))
      setMsg(r.isError ? `Tool error: ${r.text}` : `Result: ${r.text.slice(0, 300)}`)
    } catch (e) {
      setMsg((e as Error).message)
    } finally {
      setLog([...client.log]); setBusy(false)
    }
  }

  return (
    <section className="card grid gap-4 p-5">
      <div className="label">MCP server</div>
      <div className="flex flex-wrap gap-2">
        {MCP_PRESETS.map((p) => <button key={p.url} className="btn-outline" onClick={() => setUrl(p.url)}>{p.label}</button>)}
      </div>
      <div className="flex gap-2">
        <input className="field font-mono" value={url} onChange={(e) => setUrl(e.target.value)} />
        <button className="btn shrink-0" disabled={busy} onClick={connect}>Connect</button>
      </div>
      {tools.length > 0 && (
        <div className="grid gap-2 sm:grid-cols-[200px_1fr_auto]">
          <select className="field" value={tool} onChange={(e) => setTool(e.target.value)}>
            {tools.map((t) => <option key={t.name}>{t.name}</option>)}
          </select>
          <input className="field font-mono" value={args} onChange={(e) => setArgs(e.target.value)} placeholder='{"query":"luke","resource":"people"}' />
          <button className="btn-outline" disabled={busy} onClick={call}>Call tool</button>
        </div>
      )}
      {msg && <p className="text-sm">{msg}</p>}
      {log.map((l, i) => (
        <details key={i} className="rounded-xl border border-zinc-200 p-3 dark:border-zinc-800">
          <summary className="cursor-pointer text-sm font-semibold">{l.method} · {l.status} · {l.durationMs} ms</summary>
          <div className="mt-3 grid gap-3 md:grid-cols-2">
            <pre className="code">{json(l.request)}</pre><pre className="code">{json(l.response)}</pre>
          </div>
        </details>
      ))}
    </section>
  )
}
