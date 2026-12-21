import type { GNode } from './types'
import { unify } from './unify'

/** An orchestrator (an agent node with sub-agents) with a Star Wars agent (real MCP server) and a maths agent. */
export function sampleGraph(): GNode[] {
  return unify([
    { id: 'user', kind: 'user', title: 'User', desc: 'You, typing in the chat.', x: 40, y: 260 },
    {
      id: 'orch', kind: 'step', input: 'last', passOn: 'output', title: 'Orchestrator', desc: 'Receives your message and decides who should handle it.',
      body: 'You are the orchestrator in a teaching demo. Delegate Star Wars questions to the Star Wars agent and calculations to the Maths agent. Answer simple questions yourself. Use get_current_time for the date or time. Keep answers short.',
      x: 380, y: 260,
    },
    { id: 'T1', kind: 'tool', title: 'Clock', desc: 'Current date and time.', builtin: 'get_current_time', parent: 'orch', x: 380, y: 60 },
    {
      id: 'S1', kind: 'skill', title: 'Brief writer', desc: 'Write answers as a two-line brief.',
      body: '# Brief writer\n\nWhen asked for a brief, answer in exactly two lines:\n1. The answer in one sentence.\n2. One line saying how it was found.',
      parent: 'orch', x: 620, y: 60,
    },
    {
      id: 'A1', kind: 'agent', title: 'Star Wars agent', desc: 'Delegate a question about Star Wars people, planets or films. Returns the final answer only.',
      body: 'You are a Star Wars research agent. Use the Star Wars tools to look things up and answer in one or two sentences.',
      parent: 'orch', x: 760, y: 200,
    },
    { id: 'M1', kind: 'mcp', title: 'Star Wars MCP', desc: 'Public Star Wars data.', url: 'https://swapi.build/mcp', allow: '', parent: 'A1', x: 1040, y: 150 },
    {
      id: 'S2', kind: 'skill', title: 'Cite the source', desc: 'Say which record the answer came from.',
      body: '# Cite the source\n\nEnd the answer with "(source: <resource> <id or name>)".',
      parent: 'A1', x: 1040, y: 230,
    },
    {
      id: 'A2', kind: 'agent', title: 'Maths agent', desc: 'Delegate any calculation. Returns the final answer only.',
      body: 'You are a maths agent. Always use the calculator tool for arithmetic and reply with the number and one short sentence.',
      parent: 'orch', x: 760, y: 360,
    },
    { id: 'T2', kind: 'tool', title: 'Calculator', desc: 'Arithmetic.', builtin: 'calculator', parent: 'A2', x: 1040, y: 360 },
  ])
}
