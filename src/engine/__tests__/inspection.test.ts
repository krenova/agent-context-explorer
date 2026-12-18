import { describe, expect, it } from 'vitest'
import { buildComponents, rawViews, summarize } from '../inspection/components'
import { runLoop } from '../loop'
import { calculator } from '../tools/calculator'
import type { Connection, Message } from '../providers'

const conn: Connection = { protocol: 'openai-chat', baseUrl: 'https://x/v1', apiKey: 'sk-secret' }

function fakeFetch(bodies: unknown[]) {
  let n = 0
  return (async () => new Response(JSON.stringify(bodies[Math.min(n++, bodies.length - 1)]), { status: 200 })) as unknown as typeof fetch
}

const toolReply = { choices: [{ finish_reason: 'tool_calls', message: { content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: 'calculator', arguments: '{"expression":"2+3"}' } }] } }], usage: { prompt_tokens: 10, completion_tokens: 2 } }
const finalReply = { choices: [{ finish_reason: 'stop', message: { content: 'It is 5.' } }], usage: { prompt_tokens: 30, completion_tokens: 4 } }

describe('components', () => {
  it('splits calls into components and marks what is new', async () => {
    const history: Message[] = [
      { role: 'user', parts: [{ type: 'text', text: 'earlier' }] },
      { role: 'assistant', parts: [{ type: 'text', text: 'earlier answer' }] },
    ]
    const r = await runLoop({ conn, model: 'm', system: 'be brief', history, userText: '2+3?', tools: [calculator], fetchImpl: fakeFetch([toolReply, finalReply]) })
    expect(r.calls).toHaveLength(2)

    const c1 = buildComponents(r.calls[0], undefined, 2)
    expect(c1.map((c) => c.kind)).toEqual(['system', 'tools', 'history', 'user', 'response'])
    expect(c1.every((c) => c.isNew)).toBe(true)
    expect(c1[2].field).toBe('messages[0–1]')
    expect(c1[3].content).toBe('2+3?')

    const c2 = buildComponents(r.calls[1], r.calls[0], 2)
    expect(c2.map((c) => c.kind)).toEqual(['system', 'tools', 'history', 'user', 'tool', 'response'])
    expect(c2.filter((c) => c.isNew).map((c) => c.kind)).toEqual(['tool', 'response'])
    const tool = c2.find((c) => c.kind === 'tool')!
    expect(tool.title).toBe('Tool call and result: calculator')
    expect(JSON.parse(tool.content)).toEqual({ call: { name: 'calculator', arguments: { expression: '2+3' } }, result: { content: '5' } })
    expect(tool.field).toBe('messages[3–4]')
  })

  it('first turn has no history component; summaries; raw views never contain the key', async () => {
    const r = await runLoop({ conn, model: 'm', history: [], userText: 'hi', fetchImpl: fakeFetch([finalReply]) })
    expect(buildComponents(r.calls[0], undefined, 0).map((c) => c.kind)).toEqual(['user', 'response'])
    expect(summarize(r.calls[0])).toBe('final answer')
    const raw = rawViews(r.calls[0])
    expect(raw[0].title).toContain('/chat/completions')
    expect(JSON.stringify(raw)).not.toContain('sk-secret')
  })

  it('shows errors as a component', async () => {
    const f = (async () => new Response(JSON.stringify({ error: { message: 'bad key' } }), { status: 401 })) as unknown as typeof fetch
    const r = await runLoop({ conn, model: 'm', history: [], userText: 'hi', fetchImpl: f })
    const c = buildComponents(r.calls[0], undefined, 0)
    expect(c.at(-1)).toMatchObject({ kind: 'error', title: 'Error: auth' })
    expect(summarize(r.calls[0])).toBe('failed: auth')
  })
})
