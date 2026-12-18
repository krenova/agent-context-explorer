import { DEFAULT_LIMITS, DEFAULT_RETRIES, DEFAULT_MEMORY, HOST_KINDS, LEAF_KINDS, type GNode, type KbDoc, type LimitSettings, type MemorySettings } from '../../engine/setup/types'
import { BUILTIN_TOOLS } from '../../engine/tools/registry'
import { OpenFile } from '../../shared/OpenFile'
import { TOOL_LABELS, type Architecture } from './useArchitecture'

const KIND_LABEL: Record<string, string> = { user: 'User', orch: 'Orchestrator', agent: 'Sub-agent', skill: 'Skill', tool: 'Tool', mcp: 'MCP server', kb: 'Knowledge base', hook: 'Hook' }

function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <label className="grid gap-1 text-sm">
      <span className="label">{label}</span>
      {children}
      {hint && <span className="text-xs text-zinc-500">{hint}</span>}
    </label>
  )
}

function Num({ value, min = 0, onChange }: { value: number; min?: number; onChange: (n: number) => void }) {
  return <input className="field" type="number" min={min} value={value} onChange={(e) => onChange(Math.max(min, parseInt(e.target.value, 10) || 0))} />
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return <div className="grid gap-3 border-t border-zinc-100 pt-4 dark:border-zinc-800"><div className="label">{title}</div>{children}</div>
}

function MemoryLimits({ node, set }: { node: GNode; set: (p: Partial<GNode>) => void }) {
  const m: MemorySettings = { ...DEFAULT_MEMORY, ...node.memory }
  const l: LimitSettings = { ...DEFAULT_LIMITS, ...node.limits }
  const setM = (p: Partial<MemorySettings>) => set({ memory: { ...m, ...p } })
  const setL = (p: Partial<LimitSettings>) => set({ limits: { ...l, ...p } })
  const isAgent = node.kind === 'agent'
  return (
    <>
      <Section title="Memory">
        {isAgent && (
          <Field label="Between tasks" hint="The orchestrator hands this agent a task each time it delegates. Fresh means it starts empty every time.">
            <select className="field" value={m.betweenTasks} onChange={(e) => setM({ betweenTasks: e.target.value as MemorySettings['betweenTasks'] })}>
              <option value="fresh">Start fresh every task</option>
              <option value="remember_last">Remember the last few tasks</option>
            </select>
          </Field>
        )}
        {isAgent && m.betweenTasks === 'remember_last' && (
          <Field label="Tasks remembered"><Num value={m.rememberTasks} min={1} onChange={(n) => setM({ rememberTasks: n })} /></Field>
        )}
        {!isAgent && (
          <>
            <Field label="What the orchestrator remembers of the conversation" hint="Applied to the history before each turn. A tool call is never separated from its result.">
              <select className="field" value={m.strategy} onChange={(e) => setM({ strategy: e.target.value as MemorySettings['strategy'] })}>
                <option value="all">Everything</option>
                <option value="last_n">Only the last few turns</option>
                <option value="token_budget">As much as fits a token budget</option>
                <option value="summarise">Summarise older turns (an extra model call)</option>
              </select>
            </Field>
            {(m.strategy === 'last_n' || m.strategy === 'summarise') && (
              <Field label={m.strategy === 'summarise' ? 'Recent turns kept word for word' : 'Turns kept'}><Num value={m.turns} min={1} onChange={(n) => setM({ turns: n })} /></Field>
            )}
            {m.strategy === 'token_budget' && <Field label="Token budget" hint="Oldest turns are dropped first. The newest turn is always kept."><Num value={m.tokens} min={100} onChange={(n) => setM({ tokens: n })} /></Field>}
          </>
        )}
      </Section>
      <Section title="Limits per run (0 = none)">
        <Field label="API calls" hint="Always applies. The run stops with a message when it is reached."><Num value={l.maxApiCalls} min={1} onChange={(n) => setL({ maxApiCalls: n })} /></Field>
        <Field label="Tool calls"><Num value={l.maxToolCalls} onChange={(n) => setL({ maxToolCalls: n })} /></Field>
        <Field label="Total tokens (input + output)"><Num value={l.maxTokens} onChange={(n) => setL({ maxTokens: n })} /></Field>
      </Section>
    </>
  )
}

function Docs({ node, set }: { node: GNode; set: (p: Partial<GNode>) => void }) {
  const docs = node.docs ?? []
  const put = (i: number, p: Partial<KbDoc>) => set({ docs: docs.map((d, j) => (j === i ? { ...d, ...p } : d)) })
  return (
    <Section title={`Documents (${docs.length})`}>
      {docs.map((d, i) => (
        <div key={i} className="grid gap-1 rounded-lg border border-zinc-200 p-2 dark:border-zinc-800">
          <input className="field" value={d.name} aria-label="Document name" onChange={(e) => put(i, { name: e.target.value })} />
          <textarea className="field min-h-20 font-mono text-xs" value={d.text} aria-label="Document text" onChange={(e) => put(i, { text: e.target.value })} />
          <button className="btn-outline text-red-600 dark:text-red-400" onClick={() => set({ docs: docs.filter((_, j) => j !== i) })}>Remove document</button>
        </div>
      ))}
      <div className="flex gap-2">
        <button className="btn-outline" onClick={() => set({ docs: [...docs, { name: `note-${docs.length + 1}`, text: '' }] })}>+ Paste text</button>
        <OpenFile label="+ Upload .txt / .md" accept=".txt,.md,text/plain,text/markdown" onText={(text, name) => set({ docs: [...docs, { name, text }] })} />
      </div>
    </Section>
  )
}

export function NodePanel({ arch, node }: { arch: Architecture; node: GNode }) {
  const { update, remove, nodes } = arch
  const set = (patch: Partial<GNode>) => update(node.id, patch)
  const hosts = nodes.filter((n) => HOST_KINDS.includes(n.kind) && n.id !== node.id)
  const isHost = HOST_KINDS.includes(node.kind)
  const fixed = node.kind === 'user' || node.kind === 'orch'

  return (
    <div className="grid gap-4 p-4">
      <div>
        <div className="label">{KIND_LABEL[node.kind]}</div>
        <div className="font-mono text-xs text-zinc-500">{node.id}</div>
      </div>

      {node.kind === 'user' && <p className="text-sm text-zinc-500">This is you. Messages typed in the Conversation tab arrive at the orchestrator.</p>}

      {node.kind !== 'user' && (
        <Field label={node.kind === 'tool' ? 'Label' : 'Name'}>
          <input className="field" value={node.title} onChange={(e) => set({ title: e.target.value })} />
        </Field>
      )}

      {node.kind === 'agent' && (
        <Field label="Description the orchestrator sees" hint="This becomes the tool description. It decides when the orchestrator delegates.">
          <textarea className="field min-h-16" value={node.desc} onChange={(e) => set({ desc: e.target.value })} />
        </Field>
      )}

      {isHost && (
        <Field label="System instructions">
          <textarea className="field min-h-32" value={node.body ?? ''} onChange={(e) => set({ body: e.target.value })} />
        </Field>
      )}

      {node.kind === 'orch' && (
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-1" checked={node.formatHint !== false} onChange={(e) => set({ formatHint: e.target.checked })} />
          <span>Ask for formatted replies
            <span className="block text-xs text-zinc-500">Adds a short paragraph to the system prompt about Markdown, LaTeX maths and mermaid diagrams, which the chat can display. You can see it in the inspector.</span>
          </span>
        </label>
      )}

      {isHost && <MemoryLimits node={node} set={set} />}

      {node.kind === 'skill' && (
        <>
          <Field label="Description" hint="Listed in the agent's instructions so it knows when to load the skill.">
            <input className="field" value={node.desc} onChange={(e) => set({ desc: e.target.value })} />
          </Field>
          <Field label="SKILL.md" hint="Sent to the model only when the agent calls load_skill.">
            <textarea className="field min-h-40 font-mono text-xs" value={node.body ?? ''} onChange={(e) => set({ body: e.target.value })} />
          </Field>
        </>
      )}

      {node.kind === 'tool' && (
        <Field label="Built-in tool">
          <select className="field" value={node.builtin} onChange={(e) => set({ builtin: e.target.value, title: TOOL_LABELS[e.target.value] ?? e.target.value, desc: BUILTIN_TOOLS[e.target.value]?.description ?? '' })}>
            {Object.keys(BUILTIN_TOOLS).map((b) => <option key={b} value={b}>{TOOL_LABELS[b] ?? b} ({b})</option>)}
          </select>
        </Field>
      )}

      {node.kind === 'mcp' && (
        <>
          <Field label="Server URL" hint="Streamable HTTP. The server must allow calls from a web page (CORS).">
            <input className="field font-mono" placeholder="https://example.com/mcp" value={node.url ?? ''} onChange={(e) => set({ url: e.target.value })} />
          </Field>
          <Field label="Allowed tools" hint="Comma-separated names. Leave empty to allow all.">
            <input className="field font-mono" placeholder="sw_search, sw_get" value={node.allow ?? ''} onChange={(e) => set({ allow: e.target.value })} />
          </Field>
        </>
      )}

      {(node.kind === 'tool' || node.kind === 'mcp') && (
        <Field label="Retries" hint="How many more times a failing call is tried. The model is told what failed and how many tries are left; after that the tool is switched off for the run.">
          <Num value={node.retries ?? DEFAULT_RETRIES} onChange={(n) => set({ retries: n })} />
        </Field>
      )}

      {node.kind === 'kb' && (
        <>
          <Field label="How the agent uses it" hint="Injected: the best passages are added to every message. Tool: the agent decides when to search.">
            <select className="field" value={node.kbMode ?? 'tool'} onChange={(e) => set({ kbMode: e.target.value as 'inject' | 'tool' })}>
              <option value="tool">A search tool the agent can call</option>
              <option value="inject">Injected into every message</option>
            </select>
          </Field>
          <Field label="Passages returned"><Num value={node.topK ?? 3} min={1} onChange={(n) => set({ topK: n })} /></Field>
          <Docs node={node} set={set} />
        </>
      )}

      {node.kind === 'hook' && (
        <>
          <p className="text-sm text-zinc-500">A hook is a second model call that answers one yes/no question. It does not use tools of its own.</p>
          <Field label="When it runs">
            <select className="field" value={node.hookEvent ?? 'output'} onChange={(e) => set({ hookEvent: e.target.value as 'output' | 'tool_call' })}>
              <option value="output">On the agent's final answer (validator)</option>
              <option value="tool_call">Before each tool call (guard)</option>
            </select>
          </Field>
          <Field label="Question the judge answers" hint="Phrase it so that YES means it is fine.">
            <textarea className="field min-h-20" value={node.question ?? ''} onChange={(e) => set({ question: e.target.value })} />
          </Field>
          <Field label="If it fails" hint="Retry sends the reason back to the agent (up to 2 times). Block replaces the answer. Warn only records it.">
            <select className="field" value={node.onFail ?? 'retry'} onChange={(e) => set({ onFail: e.target.value as 'retry' | 'block' | 'warn' })}>
              <option value="retry">Retry with the reason</option>
              <option value="block">Block</option>
              <option value="warn">Warn only</option>
            </select>
          </Field>
          <Field label="Judge model" hint="Leave empty to use the same model as the agent.">
            <input className="field font-mono" value={node.judgeModel ?? ''} onChange={(e) => set({ judgeModel: e.target.value })} />
          </Field>
        </>
      )}

      {LEAF_KINDS.includes(node.kind) && (
        <Field label="Belongs to" hint="Or drag the node onto another agent on the canvas.">
          <select className="field" value={node.parent ?? ''} onChange={(e) => set({ parent: e.target.value })}>
            {hosts.map((h) => <option key={h.id} value={h.id}>{h.title}</option>)}
          </select>
        </Field>
      )}

      {!fixed && <button className="btn-outline text-red-600 dark:text-red-400" onClick={() => remove(node.id)}>Remove{isHost ? ' agent and its items' : ''}</button>}
    </div>
  )
}
