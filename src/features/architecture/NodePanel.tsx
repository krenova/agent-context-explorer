import { DEFAULT_LIMITS, DEFAULT_MAX_STEPS, DEFAULT_RETRIES, DEFAULT_MEMORY, FLOW_KINDS, HOST_KINDS, LEAF_KINDS, VAR_NAME, isWorkflow, type FlowCond, type FlowLink, type GNode, type KbDoc, type LimitSettings, type MemorySettings } from '../../engine/setup/types'
import { COND_LABEL } from '../../engine/setup/derive'
import { BUILTIN_TOOLS } from '../../engine/tools/registry'
import { OpenFile } from '../../shared/OpenFile'
import { TOOL_LABELS, type Architecture } from './useArchitecture'
import { Field } from './Field'
import { TIPS } from './tips'
import { Tip } from '../../shared/Tip'
import { HookFields } from './HookFields'
import type { ConnectionSettings } from '../connections/useConnection'

const KIND_LABEL: Record<string, string> = { user: 'User', orch: 'Orchestrator', agent: 'Sub-agent', skill: 'Skill', tool: 'Tool', mcp: 'MCP server', kb: 'Knowledge base', hook: 'Hook', step: 'Agent node', router: 'Router', end: 'End', fork: 'Parallel', join: 'Join' }

function Num({ value, min = 0, onChange }: { value: number; min?: number; onChange: (n: number) => void }) {
  return <input className="field" type="number" min={min} value={value} onChange={(e) => onChange(Math.max(min, parseInt(e.target.value, 10) || 0))} />
}

function Section({ title, children, tip }: { title: string; children: React.ReactNode; tip?: React.ReactNode }) {
  return (
    <section className="overflow-hidden rounded-xl border border-zinc-200 dark:border-zinc-800">
      <div className="label flex items-center border-b border-zinc-200 bg-zinc-100/70 px-3 py-2 dark:border-zinc-800 dark:bg-zinc-800/60">{title}{tip && <Tip label={`About ${title}`}>{tip}</Tip>}</div>
      <div className="grid gap-3 p-3">{children}</div>
    </section>
  )
}

function MemoryLimits({ node, set }: { node: GNode; set: (p: Partial<GNode>) => void }) {
  const m: MemorySettings = { ...DEFAULT_MEMORY, ...node.memory }
  const l: LimitSettings = { ...DEFAULT_LIMITS, ...node.limits }
  const setM = (p: Partial<MemorySettings>) => set({ memory: { ...m, ...p } })
  const setL = (p: Partial<LimitSettings>) => set({ limits: { ...l, ...p } })
  const isAgent = node.kind === 'agent'
  return (
    <>
      {node.kind !== 'step' && <Section title="Memory" tip={TIPS.memory}>
        {isAgent && (
          <Field label="Between tasks" tip={TIPS.betweenTasks} hint="The orchestrator hands this agent a task each time it delegates. Fresh means it starts empty every time.">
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
            <Field label="What the orchestrator remembers of the conversation" tip={TIPS.strategy} hint="Applied to the history before each turn. A tool call is never separated from its result.">
              <select className="field" value={m.strategy} onChange={(e) => setM({ strategy: e.target.value as MemorySettings['strategy'] })}>
                <option value="all">Everything</option>
                <option value="last_n">Only the last few turns</option>
                <option value="token_budget">As much as fits a token budget</option>
                <option value="summarise">Summarise older turns (an extra model call)</option>
              </select>
            </Field>
            {(m.strategy === 'last_n' || m.strategy === 'summarise') && (
              <Field label={m.strategy === 'summarise' ? 'Recent turns kept word for word' : 'Turns kept'} tip={TIPS.turns}><Num value={m.turns} min={1} onChange={(n) => setM({ turns: n })} /></Field>
            )}
            {m.strategy === 'token_budget' && <Field label="Token budget" tip={TIPS.tokenBudget} hint="Oldest turns are dropped first. The newest turn is always kept."><Num value={m.tokens} min={100} onChange={(n) => setM({ tokens: n })} /></Field>}
          </>
        )}
      </Section>}
      <Section title="Limits per run (0 = none)" tip={TIPS.limits}>
        <Field label="API calls" tip={TIPS.apiCalls} hint="Always applies. The run stops with a message when it is reached."><Num value={l.maxApiCalls} min={1} onChange={(n) => setL({ maxApiCalls: n })} /></Field>
        <Field label="Tool calls" tip={TIPS.toolCalls}><Num value={l.maxToolCalls} onChange={(n) => setL({ maxToolCalls: n })} /></Field>
        <Field label="Total tokens (input + output)" tip={TIPS.totalTokens}><Num value={l.maxTokens} onChange={(n) => setL({ maxTokens: n })} /></Field>
      </Section>
    </>
  )
}

/** Variables a workflow can use: your message and every name a step or join saves to. */
function varNames(nodes: GNode[]): string[] {
  return ['input', ...new Set(nodes.flatMap((n) => (n.saveAs?.trim() ? [n.saveAs.trim()] : [])))]
}

function SaveAs({ node, set }: { node: GNode; set: (p: Partial<GNode>) => void }) {
  const bad = !!node.saveAs?.trim() && !VAR_NAME.test(node.saveAs.trim())
  return (
    <Field label="Save as variable" tip={TIPS.saveAs} hint={bad ? 'Use letters, digits and _ only.' : 'Optional. Keeps what this passes on, so a later agent node can use it as {{name}} in its instructions or template.'}>
      <input className="field font-mono" placeholder="e.g. plan" value={node.saveAs ?? ''} onChange={(e) => set({ saveAs: e.target.value })} />
    </Field>
  )
}

/** The arrows out of a workflow node: where each goes and when it is taken (or, for a router, the route's name). */
function Arrows({ node, nodes, set }: { node: GNode; nodes: GNode[]; set: (p: Partial<GNode>) => void }) {
  const links = node.next ?? []
  const targets = nodes.filter((n) => FLOW_KINDS.includes(n.kind) && n.id !== node.id)
  const put = (i: number, p: Partial<FlowLink>) => set({ next: links.map((l, j) => (j === i ? { ...l, ...p } : l)) })
  const move = (i: number, d: number) => { const a = [...links]; const [x] = a.splice(i, 1); a.splice(i + d, 0, x); set({ next: a }) }
  const router = node.kind === 'router'
  const fork = node.kind === 'fork'
  const addLink = () => {
    const to = targets.find((t) => !links.some((l) => l.to === t.id)) ?? targets[0]
    if (!to) return
    let k = links.length + 1
    while (links.some((l) => l.id === `L${k}`)) k++
    set({ next: [...links, { id: `L${k}`, to: to.id, ...(router ? { route: `route_${k}`, routeDesc: '' } : {}) }] })
  }
  return (
    <Section title={router ? `Routes (${links.length})` : fork ? `Branches (${links.length})` : `Arrows out (${links.length})`} tip={router ? TIPS.routes : fork ? TIPS.branches : TIPS.arrows}>
      <p className="text-xs text-zinc-500">{router
        ? 'The router makes one API call: the model reads the text and replies with a route name. A route without a name is used when the reply matches none.'
        : fork ? 'Every arrow is a branch. All branches start at the same time with the same text, and each must lead to a Join.'
        : 'Checked in order on what this node wrote: the first arrow whose condition holds is taken. An arrow with no condition is the default ("otherwise").'}
      </p>
      {links.map((l, i) => (
        <div key={l.id} className="grid gap-2 rounded-lg border border-zinc-200 p-2 dark:border-zinc-800">
          <div className="flex items-center gap-2">
            <span className="text-xs text-zinc-500">{i + 1}. to</span>
            <select className="field" aria-label="Goes to" value={l.to} onChange={(e) => put(i, { to: e.target.value })}>
              {targets.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
            </select>
          </div>
          {router ? (
            <>
              <input className="field font-mono" aria-label="Route name" placeholder="route name, e.g. maths" value={l.route ?? ''} onChange={(e) => put(i, { route: e.target.value })} />
              <input className="field" aria-label="When to pick this route" placeholder="When to pick it (shown to the model)" value={l.routeDesc ?? ''} onChange={(e) => put(i, { routeDesc: e.target.value })} />
            </>
          ) : fork ? null : (
            <div className="flex flex-wrap items-center gap-2">
              <select className="field w-auto flex-1" aria-label="Condition" value={l.when?.check ?? 'always'}
                onChange={(e) => put(i, { when: e.target.value === 'always' ? undefined : { value: '', ...l.when, check: e.target.value as FlowCond['check'] } })}>
                <option value="always">Always (default)</option>
                {(Object.keys(COND_LABEL) as FlowCond['check'][]).map((c) => <option key={c} value={c}>If the text {COND_LABEL[c]}</option>)}
              </select>
              {l.when && l.when.check !== 'not_json' && (
                <input className="field flex-1 font-mono" aria-label="Value" placeholder={l.when.check === 'longer_than' ? 'characters' : l.when.check === 'matches' || l.when.check === 'no_match' ? 'regular expression' : 'text'}
                  value={l.when.value} onChange={(e) => put(i, { when: { ...l.when!, value: e.target.value } })} />
              )}
            </div>
          )}
          <div className="flex gap-2">
            <button className="btn-outline px-2 py-1 text-xs" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Check earlier">↑</button>
            <button className="btn-outline px-2 py-1 text-xs" disabled={i === links.length - 1} onClick={() => move(i, 1)} aria-label="Check later">↓</button>
            <button className="btn-outline ml-auto px-2 py-1 text-xs text-red-600 dark:text-red-400" onClick={() => set({ next: links.filter((_, j) => j !== i) })}>Remove</button>
          </div>
        </div>
      ))}
      <button className="btn-outline" disabled={!targets.length} onClick={addLink}>{router ? '+ Add route' : fork ? '+ Add branch' : '+ Add arrow'}</button>
      <p className="text-xs text-zinc-500">Or drag from the edge of this node to another node on the canvas.</p>
    </Section>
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

export function NodePanel({ arch, node, conn }: { arch: Architecture; node: GNode; conn?: ConnectionSettings }) {
  const { update, remove, nodes } = arch
  const set = (patch: Partial<GNode>) => update(node.id, patch)
  const hosts = nodes.filter((n) => HOST_KINDS.includes(n.kind) && n.id !== node.id && (node.kind !== 'agent' || n.kind !== 'orch'))
  const isHost = HOST_KINDS.includes(node.kind)
  const fixed = node.kind === 'user' || node.kind === 'orch'
  const flow = isWorkflow(nodes)

  return (
    <div className="grid gap-4 p-4">
      <div>
        <div className="label">{KIND_LABEL[node.kind]}</div>
        <div className="font-mono text-xs text-zinc-500">{node.id}</div>
      </div>

      {node.kind === 'user' && !flow && <p className="text-sm text-zinc-500">This is you. Messages typed in the Conversation tab arrive at the orchestrator.</p>}
      {node.kind === 'user' && flow && (
        <>
          <p className="text-sm text-zinc-500">Start: each message you type enters the workflow here, and the app follows the arrows. The app decides what runs next, not the model (except at a router).</p>
          <Field label="Most runs per message" tip={TIPS.maxSteps} hint="Loops are allowed. The run stops once agent nodes and routers have run this many times in all.">
            <Num value={node.maxSteps ?? DEFAULT_MAX_STEPS} min={1} onChange={(n) => set({ maxSteps: n })} />
          </Field>
        </>
      )}
      {node.kind === 'fork' && <p className="text-sm text-zinc-500">Parallel: every arrow out starts at the same time, each with the same text. Watch the inspector: the branches' API calls overlap. A Join waits for all of them.</p>}
      {node.kind === 'join' && <p className="text-sm text-zinc-500">Join: waits until every branch has arrived, then passes on what they wrote, labelled by the last agent node of each branch.</p>}
      {node.kind === 'end' && <p className="text-sm text-zinc-500">End: whatever arrives here is the answer you see in the chat. It is also what is kept in the conversation history for the next message.</p>}

      {node.kind !== 'user' && (
        <Field label={node.kind === 'tool' ? 'Label' : 'Name'} tip={node.kind === 'agent' ? TIPS.name : undefined}>
          <input className="field" value={node.title} onChange={(e) => set({ title: e.target.value })} />
        </Field>
      )}

      {node.kind === 'agent' && (
        <Field label={flow ? 'Description its agent node sees' : 'Description the orchestrator sees'} tip={TIPS.agentDesc} hint={`This becomes the tool description. It decides when the ${flow ? 'agent node' : 'orchestrator'} delegates.`}>
          <textarea className="field min-h-16" value={node.desc} onChange={(e) => set({ desc: e.target.value })} />
        </Field>
      )}

      {node.kind === 'router' && (
        <Field label="Instructions for the router" tip={TIPS.routerBody} hint="Sent with the list of routes. The model replies with one route name. {{name}} inserts a variable.">
          <textarea className="field min-h-20" value={node.body ?? ''} onChange={(e) => set({ body: e.target.value })} />
        </Field>
      )}

      {isHost && (
        <Field label="System instructions" tip={TIPS.system} hint={node.kind === 'step' ? `{{name}} inserts a variable: ${varNames(nodes).map((v) => `{{${v}}}`).join(', ')}.` : undefined}>
          <textarea className="field min-h-32" value={node.body ?? ''} onChange={(e) => set({ body: e.target.value })} />
        </Field>
      )}

      {node.kind === 'orch' && (
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-1" checked={node.formatHint !== false} onChange={(e) => set({ formatHint: e.target.checked })} />
          <span>Ask for formatted replies<Tip label="About formatted replies">{TIPS.formatHint}</Tip>
            <span className="block text-xs text-zinc-500">Adds a short paragraph to the system prompt about Markdown, LaTeX maths and mermaid diagrams, which the chat can display. You can see it in the inspector.</span>
          </span>
        </label>
      )}

      {node.kind === 'step' && (
        <Section title="What goes in and out">
          <Field label="It receives" tip={TIPS.input} hint="The whole workflow means your message plus everything earlier agent nodes wrote in this turn, labelled by name.">
            <select className="field" value={node.input ?? 'last'} onChange={(e) => set({ input: e.target.value as 'last' | 'all' | 'template', ...(e.target.value === 'template' && !node.inputTemplate ? { inputTemplate: 'Your message:\n{{input}}\n\nThe previous step wrote:\n{{last}}' } : {}) })}>
              <option value="last">What the previous node passed on</option>
              <option value="all">The whole workflow so far</option>
              <option value="template">A template with variables</option>
            </select>
          </Field>
          {node.input === 'template' && (
            <Field label="Template" tip={TIPS.template} hint={`Becomes the agent node's message. Variables: ${['last', ...varNames(nodes)].map((v) => `{{${v}}}`).join(', ')}. {{last}} is what the previous node passed on.`}>
              <textarea className="field min-h-24 font-mono text-xs" value={node.inputTemplate ?? ''} onChange={(e) => set({ inputTemplate: e.target.value })} />
            </Field>
          )}
          <Field label="It passes on" tip={TIPS.passOn} hint="A checker or gate can pass on what it received, so its verdict only decides the arrow.">
            <select className="field" value={node.passOn ?? 'output'} onChange={(e) => set({ passOn: e.target.value as 'output' | 'input' })}>
              <option value="output">Its own answer</option>
              <option value="input">What it received (it only decides the arrow)</option>
            </select>
          </Field>
          <Field label="Earlier turns" tip={TIPS.sees} hint="Your earlier messages and the final answers, sent as history.">
            <select className="field" value={node.sees ?? 'conversation'} onChange={(e) => set({ sees: e.target.value as 'conversation' | 'turn' })}>
              <option value="conversation">Sees the earlier conversation</option>
              <option value="turn">Sees only this turn</option>
            </select>
          </Field>
          <SaveAs node={node} set={set} />
        </Section>
      )}
      {node.kind === 'join' && <SaveAs node={node} set={set} />}

      {isHost && <MemoryLimits node={node} set={set} />}

      {(node.kind === 'step' || node.kind === 'router' || node.kind === 'fork' || node.kind === 'join' || (node.kind === 'user' && flow)) && <Arrows node={node} nodes={nodes} set={set} />}

      {node.kind === 'skill' && (
        <>
          <Field label="Description" tip={TIPS.skillDesc} hint="Listed in the agent's instructions so it knows when to load the skill.">
            <input className="field" value={node.desc} onChange={(e) => set({ desc: e.target.value })} />
          </Field>
          <Field label="SKILL.md" tip={TIPS.skillBody} hint="Sent to the model only when the agent calls load_skill.">
            <textarea className="field min-h-40 font-mono text-xs" value={node.body ?? ''} onChange={(e) => set({ body: e.target.value })} />
          </Field>
        </>
      )}

      {node.kind === 'tool' && (
        <Field label="Built-in tool" tip={TIPS.builtin}>
          <select className="field" value={node.builtin} onChange={(e) => set({ builtin: e.target.value, title: TOOL_LABELS[e.target.value] ?? e.target.value, desc: BUILTIN_TOOLS[e.target.value]?.description ?? '' })}>
            {Object.keys(BUILTIN_TOOLS).map((b) => <option key={b} value={b}>{TOOL_LABELS[b] ?? b} ({b})</option>)}
          </select>
        </Field>
      )}

      {node.kind === 'mcp' && (
        <>
          <Field label="Server URL" tip={TIPS.mcpUrl} hint="Streamable HTTP. The server must allow calls from a web page (CORS).">
            <input className="field font-mono" placeholder="https://example.com/mcp" value={node.url ?? ''} onChange={(e) => set({ url: e.target.value })} />
          </Field>
          <Field label="Allowed tools" tip={TIPS.mcpAllow} hint="Comma-separated names. Leave empty to allow all.">
            <input className="field font-mono" placeholder="sw_search, sw_get" value={node.allow ?? ''} onChange={(e) => set({ allow: e.target.value })} />
          </Field>
        </>
      )}

      {(node.kind === 'tool' || node.kind === 'mcp') && (
        <Field label="Retries" tip={TIPS.retries} hint="How many more times a failing call is tried. The model is told what failed and how many tries are left; after that the tool is switched off for the run.">
          <Num value={node.retries ?? DEFAULT_RETRIES} onChange={(n) => set({ retries: n })} />
        </Field>
      )}

      {node.kind === 'kb' && (
        <>
          <Field label="How the agent uses it" tip={TIPS.kbMode} hint="Injected: the best passages are added to every message. Tool: the agent decides when to search.">
            <select className="field" value={node.kbMode ?? 'tool'} onChange={(e) => set({ kbMode: e.target.value as 'inject' | 'tool' })}>
              <option value="tool">A search tool the agent can call</option>
              <option value="inject">Injected into every message</option>
            </select>
          </Field>
          <Field label="Passages returned" tip={TIPS.topK}><Num value={node.topK ?? 3} min={1} onChange={(n) => set({ topK: n })} /></Field>
          <Docs node={node} set={set} />
        </>
      )}

      {node.kind === 'hook' && <HookFields node={node} set={set} conn={conn} />}

      {(LEAF_KINDS.includes(node.kind) || (node.kind === 'agent' && flow)) && (
        <Field label="Belongs to" tip={TIPS.belongsTo} hint="Or drag the node onto another agent on the canvas.">
          <select className="field" value={node.parent ?? ''} onChange={(e) => set({ parent: e.target.value })}>
            {hosts.map((h) => <option key={h.id} value={h.id}>{h.title}</option>)}
          </select>
        </Field>
      )}

      {!fixed && <button className="btn-outline text-red-600 dark:text-red-400" onClick={() => remove(node.id)}>Remove{node.kind === 'step' ? ' agent node and its items' : isHost ? ' agent and its items' : ''}</button>}
    </div>
  )
}
