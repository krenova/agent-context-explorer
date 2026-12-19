import { describe, expect, it } from 'vitest'
import { buildLibrary, buildSession, parseSessions } from '../session/io'
import {
  clean, copyAll, displayName, duplicateSession, fromFile, memoryBackend, metaOf, newSession, toInput,
} from '../session/library'
import { sampleGraph } from '../setup/sample'
import type { Turn } from '../tracing/model'

const KEY = 'sk-secret-key-123'
const turn = (user: string, id = 1): Turn => ({
  id, n: 1, user, output: 'hi', stoppedBy: 'done', historyLen: 0, durationMs: 5, warnings: [],
  calls: [{ request: { model: 'm', system: 's', messages: [], tools: [] }, startedAt: 'now', wire: { url: 'https://x', headers: { authorization: `Bearer ${KEY}` }, body: {} } } as never],
})

describe('saved sessions', () => {
  it('names a session by its first message until it is renamed', () => {
    const s = newSession(sampleGraph())
    expect(displayName(metaOf(s))).toBe('New session')
    s.turns = [turn('What is   the capital\nof France?')]
    expect(displayName(metaOf(s))).toBe('What is the capital of France?')
    expect(displayName(metaOf({ ...s, name: 'Geography' }))).toBe('Geography')
  })

  it('keeps its own copy of the architecture', () => {
    const setup = sampleGraph()
    const s = newSession(setup)
    setup[0].title = 'changed'
    expect(s.setup[0].title).not.toBe('changed')
  })

  it('duplicates the architecture and the conversation under a new id', () => {
    const s = { ...newSession(sampleGraph()), turns: [turn('hello')] }
    const d = duplicateSession(s)
    expect(d.id).not.toBe(s.id)
    expect(d.turns).toHaveLength(1)
    expect(d.name).toBe('hello (copy)')
    d.turns[0].user = 'other'
    expect(s.turns[0].user).toBe('hello')
  })

  it('never stores the API key', () => {
    const s = { ...newSession(sampleGraph()), turns: [turn(`my key is ${KEY}`)] }
    expect(JSON.stringify(clean(s, [KEY]))).not.toContain(KEY)
  })

  it('lists sessions newest first and deletes them', async () => {
    const b = memoryBackend()
    const a = { ...newSession(sampleGraph(), 1000) }
    const c = { ...newSession(sampleGraph(), 2000), turns: [turn('second')] }
    await b.put(a); await b.put(c)
    expect((await b.list()).map((m) => m.id)).toEqual([c.id, a.id])
    expect((await b.list())[0].turnCount).toBe(1)
    await b.remove(c.id)
    expect((await b.list()).map((m) => m.id)).toEqual([a.id])
    const other = memoryBackend()
    await copyAll(b, other)
    expect(await other.get(a.id)).toBeTruthy()
    await b.clear()
    expect(await b.list()).toEqual([])
  })
})

describe('session files with names, and "Download all"', () => {
  it('round-trips every session in one file, without the key', () => {
    const one = { ...newSession(sampleGraph()), name: 'First', turns: [turn(`hello ${KEY}`)] }
    const two = { ...newSession(sampleGraph()), turns: [turn('second')] }
    const text = buildLibrary([toInput(one), toInput(two)], [KEY])
    expect(text).not.toContain(KEY)
    const back = parseSessions(text)
    expect(back.map((f) => f.name)).toEqual(['First', 'second'])
    expect(back[1].turns[0].user).toBe('second')
    expect(fromFile(back[0]).id).not.toBe(one.id)
  })

  it('still opens a single-session file, old ones without a name included', () => {
    const text = buildSession({ setup: sampleGraph(), turns: [turn('x')], history: [] })
    const back = parseSessions(text)
    expect(back).toHaveLength(1)
    expect(back[0].name).toBeUndefined()
  })

  it('says which session in a file is damaged', () => {
    const good = JSON.parse(buildSession({ setup: sampleGraph(), turns: [], history: [] }))
    const text = JSON.stringify({ format: 'agent-context-explorer-sessions', version: 1, savedAt: '', sessions: [good, { ...good, setup: [] }] })
    expect(() => parseSessions(text)).toThrow(/Session 2/)
    expect(() => parseSessions(JSON.stringify({ format: 'agent-context-explorer-sessions', version: 1, sessions: [] }))).toThrow(/no sessions/)
  })
})
