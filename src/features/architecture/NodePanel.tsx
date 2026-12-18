import { HOST_KINDS, LEAF_KINDS, type GNode } from '../../engine/setup/types'
import { BUILTIN_TOOLS } from '../../engine/tools/registry'
import { TOOL_LABELS, type Architecture } from './useArchitecture'

const KIND_LABEL: Record<string, string> = { user: 'User', orch: 'Orchestrator', agent: 'Sub-agent', skill: 'Skill', tool: 'Tool', mcp: 'MCP server' }

function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <label className="grid gap-1 text-sm">
      <span className="label">{label}</span>
      {children}
      {hint && <span className="text-xs text-zinc-500">{hint}</span>}
    </label>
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
