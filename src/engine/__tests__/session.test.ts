import { describe, expect, it } from 'vitest'
import { buildSession, parseSession } from '../session/io'
import { sampleGraph } from '../setup/sample'
import type { Turn } from '../tracing/model'

const turn: Turn = {
  id: 1, n: 1, user: 'hello sk-secret-key-123', output: 'hi', stoppedBy: 'done', historyLen: 0, durationMs: 5, warnings: [],
  calls: [{
    request: { model: 'm', system: 's', messages: [], tools: [] }, startedAt: 'now',
    wire: { url: 'https://x', headers: { authorization: 'Bearer sk-secret-key-123' }, body: {} },
  } as never],
}

describe('session files', () => {
  it('round-trips a session', () => {
    const text = buildSession({ setup: sampleGraph(), turns: [turn], history: [], connection: { model: 'm' } })
    const back = parseSession(text)
    expect(back.setup.length).toBe(sampleGraph().length)
    expect(back.turns[0].user).toContain('hello')
    expect(back.connection?.model).toBe('m')
  })
  it('never writes the API key, even when it appears inside a message or header', () => {
    const text = buildSession({ setup: sampleGraph(), turns: [turn], history: [] }, ['sk-secret-key-123'])
    expect(text).not.toContain('sk-secret-key-123')
  })
  it('drops an apiKey field that a file might carry', () => {
    const text = JSON.stringify({ ...JSON.parse(buildSession({ setup: sampleGraph(), turns: [], history: [] })), connection: { model: 'm', apiKey: 'abc' } })
    expect(JSON.stringify(parseSession(text))).not.toContain('abc')
  })
  it('rejects files that are not sessions or are damaged', () => {
    expect(() => parseSession('nope')).toThrow(/JSON/)
    expect(() => parseSession('{"a":1}')).toThrow(/not saved/)
    const ok = JSON.parse(buildSession({ setup: sampleGraph(), turns: [], history: [] }))
    expect(() => parseSession(JSON.stringify({ ...ok, setup: [{ id: 1 }] }))).toThrow(/damaged/)
    expect(() => parseSession(JSON.stringify({ ...ok, version: 99 }))).toThrow(/newer/)
    expect(() => parseSession(JSON.stringify({ ...ok, setup: ok.setup.filter((n: { kind: string }) => n.kind !== 'orch') }))).toThrow(/orchestrator/)
  })
  it('accepts a setup-only file', () => {
    const s = parseSession(buildSession({ setup: sampleGraph(), turns: [], history: [] }))
    expect(s.turns).toEqual([])
  })
})
