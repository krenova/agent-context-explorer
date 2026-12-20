import { useState } from 'react'
import { Tip } from '../../shared/Tip'
import { runLoop } from '../../engine/loop'
import { McpClient, type McpExchange, type McpTool } from '../../engine/mcp/client'
import { PRESETS, type CallRecord } from '../../engine/providers'
import { calculator } from '../../engine/tools/calculator'
import { toModelSettings, useConnection } from './useConnection'

const MCP_PRESETS = [
  { label: 'Star Wars (swapi.build)', url: 'https://swapi.build/mcp' },
  { label: 'Weather (Open-Meteo via Pipeworx)', url: 'https://gateway.pipeworx.io/weather/mcp' },
]

const json = (v: unknown) => JSON.stringify(v, null, 2)

/** Generation settings: how the model is asked to answer. Shown as its own section in Settings. */
export function GenerationSettings({ conn }: { conn: ReturnType<typeof useConnection> }) {
  const { s, set } = conn
  return (
    <section className="grid gap-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="grid gap-1 text-sm"><span className="flex items-center">Max tokens<Tip label="About max tokens">The most tokens the model may write in one reply, thinking included. A reply that hits it is cut off. This is per API call; the token limit on an agent is a budget for a whole run.</Tip></span>
            <input className="field font-mono" inputMode="numeric" placeholder={s.protocol === 'anthropic-messages' ? 'default 4096' : 'provider default'}
              value={s.maxTokens} onChange={(e) => set({ maxTokens: e.target.value.replace(/\D/g, '') })} />
          </label>
          <label className="grid gap-1 text-sm"><span className="flex items-center">Thinking<Tip label="About thinking">Whether the model reasons before it answers (Anthropic format only). Adaptive lets the model decide how much. Thinking tokens are billed as output, and you can read the thinking in the step list and inspector.</Tip></span>
            <select className="field" value={s.thinking} disabled={s.protocol !== 'anthropic-messages'}
              onChange={(e) => set({ thinking: e.target.value as typeof s.thinking })}>
              <option value="">Provider default</option>
              <option value="adaptive">adaptive</option>
              <option value="enabled">enabled</option>
              <option value="disabled">disabled</option>
            </select>
          </label>
          <label className="grid gap-1 text-sm"><span className="flex items-center">Effort<Tip label="About effort">How hard the model works: low is quicker and cheaper with fewer tool calls, high and max think longer. Try the same question at low and high and compare the calls.</Tip></span>
            <select className="field" value={s.effort} onChange={(e) => set({ effort: e.target.value as typeof s.effort })}>
              <option value="">Provider default</option>
              <option value="low">low</option>
              <option value="medium">medium</option>
              <option value="high">high</option>
              <option value="max">max</option>
            </select>
          </label>
        </div>
        <div className="grid gap-2 text-sm">
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={s.stream} onChange={(e) => set({ stream: e.target.checked })} />
            Stream responses (show thinking, steps and the answer as they arrive)
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={s.showThinking} onChange={(e) => set({ showThinking: e.target.checked })} />
            Show thinking in the chat
          </label>
          <p className="text-xs text-zinc-500">
            Whether thinking text appears depends on the provider and model, so try it and see. When on, the Anthropic format also asks for it
            (<code>thinking.display: "summarized"</code>); the OpenAI format shows whatever reasoning the provider sends back.
            When off, thinking is not requested or shown in the chat, but anything the model still returns is visible in the inspector.
            Turn streaming off if a provider rejects it.
          </p>
        </div>
        <p className="text-xs text-zinc-500">
          Thinking applies to the Anthropic format (sent as <code>thinking</code>); effort is sent as <code>output_config.effort</code>
          (Anthropic format) or <code>reasoning_effort</code> (OpenAI format). MiniMax M4 cannot switch thinking off: lower the effort instead.
        </p>
        {s.protocol === 'openai-chat' && (
          <label className="grid gap-1 text-sm">Effort is sent as (advanced)
            <select className="field" value={s.effortParam} onChange={(e) => set({ effortParam: e.target.value as typeof s.effortParam })}>
              <option value="reasoning_effort">reasoning_effort (OpenAI, MiniMax)</option>
              <option value="reasoning">reasoning.effort (OpenRouter)</option>
            </select>
          </label>
        )}
    </section>
  )
}

export function ConnectionsPage({ conn }: { conn: ReturnType<typeof useConnection> }) {
  const { s, set, choosePreset } = conn
  const preset = PRESETS.find((p) => p.id === s.presetId)
  const [busy, setBusy] = useState(false)
  const [calls, setCalls] = useState<CallRecord[]>([])
  const [summary, setSummary] = useState('')

  /** Clears the key everywhere it could be held: the form, this tab's storage and the device's storage. */
  function forgetKey() {
    sessionStorage.removeItem('ace-api-key')
    localStorage.removeItem('ace-api-key')
    set({ apiKey: '', rememberKey: false })
    setCalls([]); setSummary('Key forgotten.')
  }

  async function test(withTool: boolean) {
    setBusy(true); setCalls([]); setSummary('')
    try {
      const r = await runLoop({
        conn: { protocol: s.protocol, baseUrl: s.baseUrl, apiKey: s.apiKey, headerStyle: s.headerStyle, effortParam: s.effortParam },
        settings: toModelSettings(s),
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
    <div className="grid gap-8">
      <section className="grid gap-4">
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
        {s.protocol === 'anthropic-messages' && (
          <label className="grid gap-1 text-sm">Headers (advanced)
            <select className="field" value={s.headerStyle} onChange={(e) => set({ headerStyle: e.target.value as typeof s.headerStyle })}>
              <option value="standard">Standard: x-api-key + anthropic-version (Anthropic)</option>
              <option value="bearer">Bearer only: Authorization header (MiniMax)</option>
            </select>
          </label>
        )}
        <label className="flex items-center gap-2 text-sm text-zinc-600 dark:text-zinc-400">
          <input type="checkbox" checked={s.rememberKey} onChange={(e) => set({ rememberKey: e.target.checked })} />
          Remember the key on this device (otherwise it is forgotten when the tab closes). Not for shared computers.
        </label>
        {preset?.note && <p className="text-xs text-zinc-500">{preset.note}</p>}
        <div className="flex flex-wrap gap-2">
          <button className="btn" disabled={busy || !s.model} onClick={() => test(false)}>Test connection</button>
          <button className="btn-outline" disabled={busy || !s.model} onClick={() => test(true)}>Test tool call (calculator)</button>
          <button className="btn-outline" disabled={!s.apiKey && !s.rememberKey} onClick={forgetKey}>Forget key</button>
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
    <section className="grid gap-4 border-t border-zinc-100 pt-6 dark:border-zinc-800">
      <div className="label">Test an MCP server</div>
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
