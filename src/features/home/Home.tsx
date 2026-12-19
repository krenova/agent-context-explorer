import { useState } from 'react'
import { PRESETS, type Preset } from '../../engine/samples/presets'

// The front page: shown on the first visit, and again from the title or the Guide button.
// Each part of an API call is a component, the same parts the context inspector lists.

type PartId = 'system' | 'tools' | 'history' | 'knowledge' | 'user' | 'response'

const TONE: Record<PartId, { box: string; on: string; ink: string; bar: string }> = {
  system: { box: 'bg-sky-50 border-sky-200 dark:bg-sky-950/40 dark:border-sky-900', on: 'border-sky-700 dark:border-sky-400', ink: 'text-sky-800 dark:text-sky-200', bar: 'bg-sky-700 dark:bg-sky-300' },
  tools: { box: 'bg-orange-50 border-orange-200 dark:bg-orange-950/40 dark:border-orange-900', on: 'border-orange-700 dark:border-orange-400', ink: 'text-orange-800 dark:text-orange-200', bar: 'bg-orange-700 dark:bg-orange-300' },
  history: { box: 'bg-zinc-100 border-zinc-300 dark:bg-zinc-800/60 dark:border-zinc-700', on: 'border-zinc-700 dark:border-zinc-300', ink: 'text-zinc-700 dark:text-zinc-200', bar: 'bg-zinc-600 dark:bg-zinc-300' },
  knowledge: { box: 'bg-emerald-50 border-emerald-200 dark:bg-emerald-950/40 dark:border-emerald-900', on: 'border-emerald-700 dark:border-emerald-400', ink: 'text-emerald-800 dark:text-emerald-200', bar: 'bg-emerald-700 dark:bg-emerald-300' },
  user: { box: 'bg-cyan-50 border-cyan-200 dark:bg-cyan-950/40 dark:border-cyan-900', on: 'border-cyan-700 dark:border-cyan-400', ink: 'text-cyan-800 dark:text-cyan-200', bar: 'bg-cyan-700 dark:bg-cyan-300' },
  response: { box: 'bg-violet-50 border-violet-200 dark:bg-violet-950/40 dark:border-violet-900', on: 'border-violet-700 dark:border-violet-400', ink: 'text-violet-800 dark:text-violet-200', bar: 'bg-violet-700 dark:bg-violet-300' },
}

interface Part { id: PartId; name: string; field: string; bar: number; what: string; from: string; tryIt: string }

const SENT: Part[] = [
  { id: 'system', name: 'System instructions', field: 'system', bar: 45, what: 'Standing orders for the agent: who it is, how to behave, how to format answers. Sent in full with every call.', from: 'The orchestrator or sub-agent node on the Architecture canvas, plus the formatting hint if it is on.', tryIt: 'Change the orchestrator’s instructions, ask the same question, and compare the two calls.' },
  { id: 'tools', name: 'Tool definitions', field: 'tools', bar: 70, what: 'The menu of tools the model may call, each with a name, a description and the arguments it takes. The model only sees descriptions, never the code.', from: 'Every tool, MCP server, skill, knowledge base and sub-agent attached to this agent.', tryIt: 'Attach a second tool and watch the definitions grow, and the token count with them.' },
  { id: 'history', name: 'Conversation history', field: 'messages[0–n]', bar: 95, what: 'Earlier turns, replayed every time. The model has no memory: this is its memory.', from: 'Earlier turns, trimmed by the memory setting (everything, the last few turns, a token budget, or a summary).', tryIt: 'Set memory to the last 2 turns and see older messages disappear from the next call.' },
  { id: 'knowledge', name: 'Knowledge passages', field: 'messages[n]', bar: 40, what: 'Passages from your documents that match the message, added before the model answers.', from: 'A knowledge base set to be injected into every message. In tool mode the agent searches instead.', tryIt: 'Open the Level 3 example and find the passages the agent searched for.' },
  { id: 'user', name: 'Your message', field: 'messages[last]', bar: 20, what: 'What you typed, or the task an orchestrator gave a sub-agent.', from: 'The chat box, or the task text a parent agent writes when it delegates.', tryIt: 'Ask a maths question and find the task the orchestrator wrote for the Maths agent.' },
]
const BACK: Part = { id: 'response', name: 'Response', field: 'choices / content', bar: 28, what: 'Thinking (if shown), then either an answer or a tool call. A tool call makes the app run the tool and send the model another request.', from: 'The provider. The inspector shows the raw response, rebuilt from the stream.', tryIt: 'Find a turn with several calls and follow how each response becomes the next request.' }

const LOOP = ['The app sends the request.', 'The model replies with a tool call.', 'The app runs the tool and adds the result.', 'It sends again, until the model answers.']

const TEACHES: Record<string, string> = {
  persona: 'A system prompt and a conversation. Nothing else.',
  tools: 'A calculator and a clock: the model asks, the app runs.',
  skills: 'Instructions and passages added only when needed.',
  subagents: 'An orchestrator delegates; each agent gets a fresh context.',
  mcp: 'Tools from a server on the web. Needs that server to be up.',
}

const STEPS: [string, string][] = [
  ['Get an API key', 'From OpenAI, Anthropic, OpenRouter or MiniMax. Set a monthly spend limit.'],
  ['Open Settings', 'The gear, top right. Pick the provider, paste the key, press Test connection.'],
  ['Send a message', 'Try “What is (17.5 × 4) − 2⁵?” and watch the steps appear live.'],
  ['Click the answer', 'The inspector opens: every API call of that turn, part by part.'],
]

function Logo() {
  return (
    <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden className="text-indigo-600 dark:text-indigo-400">
      <rect x="3" y="4" width="18" height="4" rx="1" /><rect x="3" y="10" width="18" height="4" rx="1" /><rect x="3" y="16" width="11" height="4" rx="1" />
    </svg>
  )
}

function PartButton({ p, on, onPick }: { p: Part; on: boolean; onPick: () => void }) {
  const t = TONE[p.id]
  return (
    <button type="button" onClick={onPick} aria-pressed={on}
      className={`flex min-h-13 items-center gap-3 rounded-xl border-2 px-4 py-3 text-left transition-transform hover:translate-x-1 motion-reduce:transition-none motion-reduce:hover:translate-x-0 ${t.box} ${t.ink} ${on ? t.on : ''}`}>
      <span className="flex-1 text-[15px] font-bold">{p.name}</span>
      <span className="font-mono text-xs">{p.field}</span>
    </button>
  )
}

export function Home({ onOpenApp, onExample, onUse, onSettings }: {
  onOpenApp: () => void
  onExample: (p: Preset) => void
  onUse: (p: Preset) => void
  onSettings: () => void
}) {
  const [sel, setSel] = useState<PartId>('system')
  const cur = [...SENT, BACK].find((p) => p.id === sel)!
  const tone = TONE[cur.id]
  const tryPreset = PRESETS.find((p) => p.id === 'tools') ?? PRESETS.find((p) => p.sample)!
  const jump = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  const link = 'rounded-lg px-2 py-2.5 text-[15px] font-semibold text-zinc-700 hover:text-zinc-950 dark:text-zinc-300 dark:hover:text-white'
  const dark = 'rounded-xl bg-zinc-900 px-4 py-2.5 text-[15px] font-semibold text-white hover:bg-zinc-700 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-white'

  return (
    <div className="min-h-dvh">
      <header className="mx-auto flex max-w-[70rem] flex-wrap items-center gap-x-4 gap-y-1 px-4 py-4 sm:px-6 sm:py-5">
        <div className="flex flex-1 items-center gap-2.5">
          <Logo />
          <span className="font-display text-lg font-bold sm:text-xl">Agent context explorer</span>
        </div>
        <nav className="flex items-center gap-1 sm:gap-3">
          <button type="button" className={`hidden sm:block ${link}`} onClick={() => jump('home-anatomy')}>How it works</button>
          <button type="button" className={`hidden sm:block ${link}`} onClick={() => jump('home-start')}>Get started</button>
          <button type="button" className={dark} onClick={onOpenApp}>Open the app</button>
        </nav>
      </header>

      <main>
        <section className="mx-auto flex max-w-[70rem] flex-wrap items-center gap-10 px-4 pt-8 pb-10 sm:px-6 md:gap-12 md:pt-14">
          <div className="min-w-0 flex-[1_1_420px]">
            <div className="text-xs font-bold tracking-[.1em] text-indigo-600 uppercase dark:text-indigo-400">A teaching tool for AI agents</div>
            <h1 className="mt-3.5 mb-4 font-display text-[clamp(34px,5vw,56px)] leading-[1.05] font-bold">See exactly what your agent sends to the model.</h1>
            <p className="mb-7 max-w-[34rem] text-lg leading-relaxed text-zinc-600 dark:text-zinc-400">Draw an agent on a canvas, chat with it, then open any turn to see every API call: what went in, what came back, and why.</p>
            <div className="flex flex-wrap gap-3">
              <button type="button" onClick={() => jump('home-start')}
                className="rounded-xl bg-indigo-600 px-5 py-3.5 text-base font-semibold text-white hover:bg-indigo-700">Start in 4 steps</button>
              <button type="button" onClick={() => onExample(tryPreset)}
                className="rounded-xl border border-zinc-200 bg-white px-5 py-3.5 text-base font-semibold hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:hover:bg-zinc-800">Try an example, no key needed</button>
            </div>
            <p className="mt-4 text-[13px] text-zinc-500">Runs in your browser. You bring your own API key; it never leaves this device except to your provider.</p>
          </div>
          <div className="card min-w-0 flex-[1_1_360px] p-5" aria-hidden>
            <div className="mb-3 flex justify-between text-xs text-zinc-500"><span className="font-bold tracking-[.08em] uppercase">API call 2 of 4</span><span>1,840 tokens in · 96 out</span></div>
            <div className="grid gap-2">
              {[...SENT, BACK].map((p) => (
                <div key={p.id} className={`flex items-center gap-2.5 rounded-lg border px-3 py-2.5 text-sm ${TONE[p.id].box} ${TONE[p.id].ink}`}>
                  <span className="flex-1 font-semibold">{p.name}</span>
                  <span className="hidden font-mono text-[11px] opacity-80 sm:inline">{p.field}</span>
                  <span className={`h-1.5 rounded-full opacity-40 ${TONE[p.id].bar}`} style={{ width: p.bar }} />
                </div>
              ))}
            </div>
          </div>
        </section>

        <section id="home-anatomy" className="scroll-mt-4 border-y border-zinc-100 bg-white dark:border-zinc-800 dark:bg-zinc-900">
          <div className="mx-auto max-w-[70rem] px-4 py-14 sm:px-6 md:py-16">
            <h2 className="mb-2 font-display text-3xl font-bold md:text-[34px]">Anatomy of one API call</h2>
            <p className="mb-8 max-w-[44rem] text-[17px] text-zinc-600 dark:text-zinc-400">Every time the agent thinks, the app sends the model one request built from these parts. Click a part to see where it comes from. The inspector lists the same parts for every call.</p>
            <div className="flex flex-wrap items-start gap-8">
              <div className="grid min-w-0 flex-[1_1_340px] gap-2.5">
                <div className="label">Sent to the model</div>
                {SENT.map((p) => <PartButton key={p.id} p={p} on={sel === p.id} onPick={() => setSel(p.id)} />)}
                <div className="label mt-2.5">Comes back</div>
                <PartButton p={BACK} on={sel === BACK.id} onPick={() => setSel(BACK.id)} />
              </div>
              <div className={`min-w-0 flex-[1_1_380px] rounded-2xl border p-6 md:p-7 ${tone.box}`} aria-live="polite">
                <div className={`font-mono text-[13px] ${tone.ink}`}>{cur.field}</div>
                <h3 className={`mt-1.5 mb-3 font-display text-[26px] font-bold ${tone.ink}`}>{cur.name}</h3>
                <p className="mb-5 text-base leading-relaxed text-zinc-800 dark:text-zinc-200">{cur.what}</p>
                <div className="label">Where it comes from in the app</div>
                <p className="mt-1.5 mb-5 text-[15px] leading-relaxed text-zinc-700 dark:text-zinc-300">{cur.from}</p>
                <div className="label">Try this</div>
                <p className="mt-1.5 text-[15px] leading-relaxed text-zinc-700 dark:text-zinc-300">{cur.tryIt}</p>
              </div>
            </div>
            <ol className="mt-10 grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-3">
              {LOOP.map((t, i) => (
                <li key={t} className="rounded-xl border border-zinc-200 bg-zinc-50 p-4 dark:border-zinc-800 dark:bg-zinc-950">
                  <div className="font-display text-[22px] font-bold text-indigo-600 dark:text-indigo-400">{i + 1}</div>
                  <div className="text-[15px] leading-normal text-zinc-700 dark:text-zinc-300">{t}</div>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className="mx-auto max-w-[70rem] px-4 pt-14 sm:px-6 md:pt-16">
          <h2 className="mb-2 font-display text-3xl font-bold md:text-[34px]">Start simple, then build up</h2>
          <p className="mb-6 max-w-[44rem] text-[17px] text-zinc-600 dark:text-zinc-400">Built-in architectures, each adding one idea. Levels 1 to 4 come with a recorded example you can inspect without an API key.</p>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(190px,1fr))] gap-3">
            {PRESETS.map((p) => (
              <div key={p.id} className="card flex flex-col gap-1.5 p-[18px]">
                <div className="text-xs font-bold tracking-[.08em] text-indigo-600 uppercase dark:text-indigo-400">{p.level}</div>
                <div className="font-display text-xl font-bold">{p.name}</div>
                <div className="flex-1 text-sm leading-normal text-zinc-600 dark:text-zinc-400">{TEACHES[p.id] ?? p.summary}</div>
                {p.sample
                  ? <button type="button" className="self-start py-2 text-sm font-semibold text-indigo-600 hover:text-indigo-800 dark:text-indigo-400 dark:hover:text-indigo-300" onClick={() => onExample(p)}>Open the example</button>
                  : <button type="button" className="self-start py-2 text-sm font-semibold text-indigo-600 hover:text-indigo-800 dark:text-indigo-400 dark:hover:text-indigo-300" onClick={() => onUse(p)}>Use this architecture</button>}
              </div>
            ))}
          </div>
        </section>

        <section id="home-start" className="mx-auto max-w-[70rem] scroll-mt-4 px-4 py-14 sm:px-6 md:py-16">
          <h2 className="mb-6 font-display text-3xl font-bold md:text-[34px]">Get started in 4 steps</h2>
          <ol className="grid grid-cols-[repeat(auto-fit,minmax(230px,1fr))] gap-4">
            {STEPS.map(([title, text], i) => (
              <li key={title} className="card p-5">
                <div className="font-bold text-indigo-600 dark:text-indigo-400">{i + 1} · {title}</div>
                <p className="mt-2 leading-relaxed text-zinc-600 dark:text-zinc-400">{text}</p>
                {i === 1 && <button type="button" className="btn-outline mt-3" onClick={onSettings}>Open Settings</button>}
              </li>
            ))}
          </ol>
          <div className="mt-6 flex flex-wrap items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-5 py-4 text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden className="mt-0.5 flex-none"><rect x="4" y="11" width="16" height="9" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></svg>
            <p className="flex-[1_1_280px] text-[15px] leading-relaxed"><b>On a shared computer:</b> leave “Remember the key” unticked and untick “Keep sessions on this device”. Your conversations stay in this browser and are never sent anywhere but your provider.</p>
          </div>
        </section>
      </main>

      <footer className="mx-auto flex max-w-[70rem] flex-wrap items-center gap-3 border-t border-zinc-200 px-4 pt-6 pb-12 text-sm text-zinc-500 sm:px-6 dark:border-zinc-800">
        <span className="flex-1">You can come back to this page from the Guide button, or by clicking the title.</span>
        <button type="button" className={dark} onClick={onOpenApp}>Open the app</button>
      </footer>
    </div>
  )
}
