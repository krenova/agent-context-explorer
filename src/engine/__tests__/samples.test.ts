import { describe, expect, it } from 'vitest'
import { PRESETS, DEFAULT_PRESET, presetGraph } from '../samples/presets'
import { replaySample, SAMPLE_URL } from '../samples/replay'
import { specFromGraph, validate } from '../setup/derive'

describe('built-in architectures', () => {
  it('are all valid and have lesson notes', () => {
    for (const p of PRESETS) {
      expect(validate(p.graph()), p.id).toEqual([])
      expect(specFromGraph(p.graph()), p.id).toBeTruthy()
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
})
