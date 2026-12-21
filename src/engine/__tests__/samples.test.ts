import { describe, expect, it } from 'vitest'
import { BLANKS, PRESETS, DEFAULT_PRESET, presetGraph } from '../samples/presets'
import { replaySample, SAMPLE_URL } from '../samples/replay'
import { validate, workflowFromGraph } from '../setup/derive'
import { specFromGraph } from './helpers'
import { flowPathOf } from '../tracing/live'

describe('built-in architectures', () => {
  it('are all valid and have lesson notes', () => {
    for (const p of PRESETS) {
      expect(validate(p.graph()), p.id).toEqual([])
      expect(workflowFromGraph(p.graph()), p.id).toBeTruthy()
      expect(p.graph().some((n) => (n.kind as string) === 'orch'), p.id).toBe(false)
      expect(p.lookFor.length, p.id).toBeGreaterThan(0)
    }
    expect(presetGraph('nope')).toEqual(presetGraph(DEFAULT_PRESET))
  })
  it('only the extra level needs an MCP server', () => {
    for (const p of PRESETS) expect(p.graph().some((n) => n.kind === 'mcp'), p.id).toBe(p.id === 'mcp')
  })

  for (const p of PRESETS.filter((x) => x.sample)) {
    it(`"${p.level} · ${p.name}" replays its recorded example exactly`, async () => {
      const { turns, history } = await replaySample(p.graph(), p.sample!)
      expect(turns).toHaveLength(p.sample!.turns.length)
      for (const t of turns) {
        expect(t.stoppedBy).toBe('done')
        expect(t.error).toBeUndefined()
        expect(t.calls.every((c) => c.wire.url.startsWith(SAMPLE_URL) && !c.error)).toBe(true)
        expect(t.steps?.length).toBeGreaterThan(0)
      }
      expect(history.length).toBeGreaterThan(0)
    })
  }

  it('the tools example really runs the calculator', async () => {
    const p = PRESETS.find((x) => x.id === 'tools')!
    const { turns } = await replaySample(p.graph(), p.sample!)
    const resultMsg = turns[0].calls[1].request.messages.at(-1)!
    expect(JSON.stringify(resultMsg)).toContain('38')
    expect(turns[1].calls[0].request.messages.length).toBeGreaterThan(turns[0].calls[0].request.messages.length)
  })
  it('the sub-agent example nests the maths agent under the orchestrator and runs the rule hook', async () => {
    const p = PRESETS.find((x) => x.id === 'subagents')!
    const { turns } = await replaySample(p.graph(), p.sample!)
    const calls = turns[0].calls
    expect(calls.map((c) => c.meta?.agentName)).toEqual(['Orchestrator', 'Maths agent', 'Maths agent', 'Maths agent', 'Orchestrator'])
    expect(calls[1].meta?.parentRunId).toBe(calls[0].meta?.runId)
    expect(turns[0].steps!.some((s) => s.kind === 'hook' && /no API call/.test(s.detail ?? ''))).toBe(true)
  })
  it('the skills example loads the skill and finds the passage', async () => {
    const p = PRESETS.find((x) => x.id === 'skills')!
    const { turns } = await replaySample(p.graph(), p.sample!)
    const last = JSON.stringify(turns[0].calls[2].request.messages)
    expect(last).toContain('exactly two lines')
    expect(last).toContain('everything the model reads in one API call')
  })
  it('the workflow example loops until the critic approves, and passes the draft on', async () => {
    const p = PRESETS.find((x) => x.id === 'workflow')!
    const { turns, history } = await replaySample(p.graph(), p.sample!)
    expect(flowPathOf(turns[0].steps)).toEqual(['P1', 'P2', 'P1', 'P2'])
    expect(flowPathOf(turns[1].steps)).toEqual(['P1', 'P2'])
    // The answer is the approved draft, not the critic's verdict.
    expect(turns[0].output).toMatch(/^A context window is everything/)
    // The writer's second call sees the whole workflow so far, feedback included.
    const second = JSON.stringify(turns[0].calls[2].request.messages)
    expect(second).toContain('Critic wrote')
    expect(second).toContain('REVISE')
    // The critic sees only the draft.
    expect(JSON.stringify(turns[0].calls[1].request.messages)).not.toContain('User message')
    // Turn 2: the writer sees turn 1 as history; the history holds only messages and final answers.
    expect(JSON.stringify(turns[1].calls[0].request.messages)).toContain('everything the model can read at once')
    expect(history).toHaveLength(4)
  })
  it('the router example makes one routing call and runs only the chosen step', async () => {
    const p = PRESETS.find((x) => x.id === 'router')!
    const { turns } = await replaySample(p.graph(), p.sample!)
    expect(turns[0].calls[0].meta?.purpose).toBe('route')
    expect(flowPathOf(turns[0].steps)).toEqual(['R1', 'P1'])
    expect(flowPathOf(turns[1].steps)).toEqual(['R1', 'P2'])
    expect(turns[0].output).toContain('36')
    expect(turns[1].calls.map((c) => c.meta?.agentName)).toEqual(['Triage (router)', 'Writer'])
  })
  it('the team example fills variables into templates and nests the sub-agent under its step', async () => {
    const p = PRESETS.find((x) => x.id === 'team')!
    expect(validate(p.graph())).toEqual([])
    const { turns } = await replaySample(p.graph(), p.sample!)
    const t = turns[0]
    expect(flowPathOf(t.steps)).toEqual(['P1', 'P2', 'P3'])
    // The Budget step's message is its template with {{plan}} filled in.
    const budget = JSON.stringify(t.calls[1].request.messages)
    expect(budget).toContain('Work out the costs in this plan')
    expect(budget).toContain('rock-pool study')
    expect(t.calls.map((c) => c.meta?.agentName)).toEqual(['Planner', 'Budget', 'Maths agent', 'Maths agent', 'Maths agent', 'Maths agent', 'Maths agent', 'Budget', 'Writer'])
    // The Writer gets {{input}}, {{plan}} and {{totals}}, but none of the Maths agent's working.
    const writer = JSON.stringify(t.calls.at(-1)!.request.messages)
    expect(writer).toContain('hostel $35 per student')
    expect(writer).toContain('$145 per student')
    expect(writer).not.toContain('2900/20')
    expect(writer).not.toContain('no value yet')
    expect(t.output).toContain('$145 per student')
  })

  it('the parallel example runs both branches and joins them, labelled, for the judge', async () => {
    const p = PRESETS.find((x) => x.id === 'parallel')!
    expect(validate(p.graph())).toEqual([])
    const { turns } = await replaySample(p.graph(), p.sample!)
    const t = turns[0]
    expect(new Set(flowPathOf(t.steps))).toEqual(new Set(['F1', 'P1', 'P2', 'J1', 'P3']))
    expect(flowPathOf(t.steps).slice(-2)).toEqual(['J1', 'P3'])
    // Both branches got your question, not each other's answers.
    for (const name of ['For', 'Against']) {
      const c = t.calls.find((x) => x.meta?.agentName === name)!
      expect(JSON.stringify(c.request.messages)).toContain('AI tutors for homework')
    }
    const judge = JSON.stringify(t.calls.find((x) => x.meta?.agentName === 'Judge')!.request.messages)
    expect(judge).toContain('For wrote')
    expect(judge).toContain('Against wrote')
    expect(judge).toContain('patient, instant help')
    expect(judge).toContain('skip that struggle')
  })
  it('offers one blank to build from: Start, an agent node, End', () => {
    expect(BLANKS).toHaveLength(1)
    const g = BLANKS[0].graph()
    expect(validate(g)).toEqual([])
    expect(g.map((n) => n.kind).sort()).toEqual(['end', 'step', 'user'])
    expect(specFromGraph(g)?.subagents).toEqual([])
    expect(workflowFromGraph(g)).toBeTruthy()
  })
})
