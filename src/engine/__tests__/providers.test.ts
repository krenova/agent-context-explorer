import { describe, expect, it } from 'vitest'
import { callModel, type Connection } from '../providers'
import { runLoop } from '../loop'
import { calculator, evaluate } from '../tools/calculator'

type Handler = (url: string, init: RequestInit) => { status?: number; body: unknown }
function fakeFetch(handlers: Handler[]) {
  const seen: { url: string; headers: Record<string, string>; body: any }[] = []
  let n = 0
  const f = (async (url: string, init: RequestInit) => {
    seen.push({ url, headers: init.headers as Record<string, string>, body: JSON.parse(init.body as string) })
    const r = handlers[Math.min(n++, handlers.length - 1)](url, init)
    return new Response(JSON.stringify(r.body), { status: r.status ?? 200, headers: { 'content-type': 'application/json' } })
  }) as unknown as typeof fetch
  return { f, seen }
}

const oai: Connection = { protocol: 'openai-chat', baseUrl: 'https://api.minimax.io/v1/', apiKey: 'sk-secret' }
const ant: Connection = { protocol: 'anthropic-messages', baseUrl: 'https://api.anthropic.com', apiKey: 'sk-ant-secret' }

describe('openai-chat adapter', () => {
  it('builds the request, parses tool calls and reasoning, redacts the key', async () => {
    const { f, seen } = fakeFetch([() => ({ body: {
      model: 'MiniMax-M4',
      choices: [{ finish_reason: 'tool_calls', message: { content: null, reasoning_content: 'need math',
        tool_calls: [{ id: 'c1', type: 'function', function: { name: 'calculator', arguments: '{"expression":"2+3"}' } }] } }],
      usage: { prompt_tokens: 50, completion_tokens: 9 },
    } })])
    const rec = await callModel(oai, { model: 'MiniMax-M4', system: 'sys', messages: [{ role: 'user', parts: [{ type: 'text', text: 'hi' }] }],
      tools: [{ name: 'calculator', description: 'd', parameters: { type: 'object' } }] }, { fetchImpl: f })
    expect(seen[0].url).toBe('https://api.minimax.io/v1/chat/completions')
    expect(seen[0].headers.authorization).toBe('Bearer sk-secret')
    expect(seen[0].body.messages[0]).toEqual({ role: 'system', content: 'sys' })
    expect(seen[0].body.tools[0].function.name).toBe('calculator')
    expect(rec.wire.headers.authorization).toBe('Bearer •••')
    expect(JSON.stringify(rec)).not.toContain('sk-secret')
    expect(rec.response?.finishReason).toBe('tool_calls')
    expect(rec.response?.parts).toEqual([
      { type: 'thinking', text: 'need math', field: 'reasoning_content' },
      { type: 'tool_call', id: 'c1', name: 'calculator', args: { expression: '2+3' }, rawArgs: '{"expression":"2+3"}' },
    ])
    expect(rec.response?.usage).toEqual({ inputTokens: 50, outputTokens: 9 })
  })

  it('classifies HTTP errors', async () => {
    const { f } = fakeFetch([() => ({ status: 401, body: { error: { message: 'Incorrect API key' } } })])
    const rec = await callModel(oai, { model: 'm', messages: [] }, { fetchImpl: f })
    expect(rec.error).toEqual({ kind: 'auth', message: '401: Incorrect API key' })
  })

  it('explains network (CORS) failures', async () => {
    const f = (async () => { throw new TypeError('Failed to fetch') }) as unknown as typeof fetch
    const rec = await callModel(oai, { model: 'm', messages: [] }, { fetchImpl: f })
    expect(rec.error?.kind).toBe('network')
    expect(rec.error?.message).toMatch(/CORS/)
  })
})

describe('anthropic-messages adapter', () => {
  it('builds the request with browser header and default max_tokens', async () => {
    const { f, seen } = fakeFetch([() => ({ body: { model: 'x', stop_reason: 'end_turn', content: [{ type: 'text', text: 'ok' }], usage: { input_tokens: 3, output_tokens: 1 } } })])
    const rec = await callModel(ant, { model: 'x', system: 'sys', messages: [{ role: 'user', parts: [{ type: 'text', text: 'hi' }] }] }, { fetchImpl: f })
    expect(seen[0].url).toBe('https://api.anthropic.com/v1/messages')
    expect(seen[0].headers['anthropic-dangerous-direct-browser-access']).toBe('true')
    expect(seen[0].headers['x-api-key']).toBe('sk-ant-secret')
    expect(seen[0].body).toMatchObject({ model: 'x', max_tokens: 4096, system: 'sys' })
    expect(rec.wire.headers['x-api-key']).toBe('•••')
    expect(rec.response?.finishReason).toBe('stop')
  })
})

describe('MiniMax and generation settings', () => {
  const mm: Connection = { protocol: 'anthropic-messages', baseUrl: 'https://api.minimax.io/anthropic', apiKey: 'mm-secret', headerStyle: 'bearer' }
  const ok = () => ({ body: { stop_reason: 'end_turn', content: [{ type: 'text', text: 'hi' }] } })
  const msgs = [{ role: 'user' as const, parts: [{ type: 'text' as const, text: 'hi' }] }]

  it('bearer style sends only content-type and Authorization (the only headers MiniMax allows from a web page)', async () => {
    const { f, seen } = fakeFetch([ok])
    const rec = await callModel(mm, { model: 'MiniMax-M4', messages: msgs }, { fetchImpl: f })
    expect(Object.keys(seen[0].headers).sort()).toEqual(['authorization', 'content-type'])
    expect(seen[0].headers.authorization).toBe('Bearer mm-secret')
    expect(rec.wire.headers.authorization).toBe('Bearer •••')
    expect(JSON.stringify(rec)).not.toContain('mm-secret')
  })

  it('sends max_tokens, thinking and effort only when set (Anthropic format)', async () => {
    const { f, seen } = fakeFetch([ok, ok])
    await callModel(mm, { model: 'm', messages: msgs, settings: { maxTokens: 2048, thinking: 'adaptive', effort: 'low' } }, { fetchImpl: f })
    expect(seen[0].body).toMatchObject({ max_tokens: 2048, thinking: { type: 'adaptive' }, output_config: { effort: 'low' } })
    await callModel(mm, { model: 'm', messages: msgs }, { fetchImpl: f })
    expect(seen[1].body.thinking).toBeUndefined()
    expect(seen[1].body.output_config).toBeUndefined()
    expect(seen[1].body.max_tokens).toBe(4096)
  })

  it('sends reasoning_effort and max_tokens (OpenAI format)', async () => {
    const { f, seen } = fakeFetch([() => ({ body: { choices: [{ finish_reason: 'stop', message: { content: 'hi' } }] } })])
    await callModel(oai, { model: 'm', messages: msgs, settings: { maxTokens: 500, effort: 'high' } }, { fetchImpl: f })
    expect(seen[0].body).toMatchObject({ max_tokens: 500, reasoning_effort: 'high' })
  })

  it('the loop passes settings to every call', async () => {
    const { f, seen } = fakeFetch([ok])
    await runLoop({ conn: mm, model: 'm', history: [], userText: 'x', settings: { thinking: 'enabled' }, fetchImpl: f })
    expect(seen[0].body.thinking).toEqual({ type: 'enabled' })
  })
})

describe('OpenRouter', () => {
  const or: Connection = { protocol: 'openai-chat', baseUrl: 'https://openrouter.ai/api/v1', apiKey: 'or-secret', effortParam: 'reasoning' }
  const msgs = [{ role: 'user' as const, parts: [{ type: 'text' as const, text: 'hi' }] }]

  it('sends effort as reasoning.effort', async () => {
    const { f, seen } = fakeFetch([() => ({ body: { choices: [{ finish_reason: 'stop', message: { content: 'hi' } }] } })])
    await callModel(or, { model: 'openai/gpt-4.1-mini', messages: msgs, settings: { effort: 'max' } }, { fetchImpl: f })
    expect(seen[0].url).toBe('https://openrouter.ai/api/v1/chat/completions')
    expect(seen[0].body.reasoning).toEqual({ effort: 'max' })
    expect(seen[0].body.reasoning_effort).toBeUndefined()
  })

  it('reads reasoning and sends reasoning_details back unchanged with tool calls', async () => {
    const details = [{ type: 'reasoning.text', text: 'think', format: 'x' }]
    const { f, seen } = fakeFetch([
      () => ({ body: { choices: [{ finish_reason: 'tool_calls', message: { content: null, reasoning: 'think', reasoning_details: details,
        tool_calls: [{ id: 'c1', type: 'function', function: { name: 'calculator', arguments: '{"expression":"1+1"}' } }] } }] } }),
      () => ({ body: { choices: [{ finish_reason: 'stop', message: { content: '2' } }] } }),
    ])
    const r = await runLoop({ conn: or, model: 'm', history: [], userText: 'x', tools: [calculator], fetchImpl: f })
    expect(r.calls[0].response?.parts[0]).toMatchObject({ type: 'thinking', text: 'think', field: 'reasoning' })
    const assistant = seen[1].body.messages[1]
    expect(assistant.reasoning_details).toEqual(details)
    expect(assistant.reasoning_content).toBeUndefined()
  })
})

describe('agent loop with the calculator, in both formats', () => {
  it('openai-chat: tool call, tool result, final answer', async () => {
    const { f, seen } = fakeFetch([
      () => ({ body: { choices: [{ finish_reason: 'tool_calls', message: { content: null, reasoning_content: 'r',
        tool_calls: [{ id: 'c1', type: 'function', function: { name: 'calculator', arguments: '{"expression":"(2+3)*4"}' } }] } }] } }),
      () => ({ body: { choices: [{ finish_reason: 'stop', message: { content: 'It is 20.' } }] } }),
    ])
    const r = await runLoop({ conn: oai, model: 'm', history: [], userText: 'what is (2+3)*4', tools: [calculator], fetchImpl: f })
    expect(r.stoppedBy).toBe('done')
    expect(r.output).toBe('It is 20.')
    expect(r.calls).toHaveLength(2)
    const msgs = seen[1].body.messages
    expect(msgs[1]).toMatchObject({ role: 'assistant', content: null, reasoning_content: 'r', tool_calls: [{ id: 'c1' }] })
    expect(msgs[2]).toEqual({ role: 'tool', tool_call_id: 'c1', content: '20' })
  })

  it('anthropic-messages: thinking and tool_use go back, tool_result first', async () => {
    const { f, seen } = fakeFetch([
      () => ({ body: { stop_reason: 'tool_use', content: [
        { type: 'thinking', thinking: 't', signature: 'sig' },
        { type: 'tool_use', id: 'tu1', name: 'calculator', input: { expression: '2^10' } }] } }),
      () => ({ body: { stop_reason: 'end_turn', content: [{ type: 'text', text: '1024' }] } }),
    ])
    const r = await runLoop({ conn: ant, model: 'm', history: [], userText: '2^10?', tools: [calculator], fetchImpl: f })
    expect(r.output).toBe('1024')
    const msgs = seen[1].body.messages
    expect(msgs[1].content).toEqual([
      { type: 'thinking', thinking: 't', signature: 'sig' },
      { type: 'tool_use', id: 'tu1', name: 'calculator', input: { expression: '2^10' } },
    ])
    expect(msgs[2]).toEqual({ role: 'user', content: [{ type: 'tool_result', tool_use_id: 'tu1', content: '1024' }] })
  })

  it('stops at the API call limit', async () => {
    const { f } = fakeFetch([() => ({ body: { choices: [{ finish_reason: 'tool_calls', message: { content: null,
      tool_calls: [{ id: 'c', type: 'function', function: { name: 'calculator', arguments: '{"expression":"1"}' } }] } }] } })])
    const r = await runLoop({ conn: oai, model: 'm', history: [], userText: 'loop', tools: [calculator], fetchImpl: f, maxApiCalls: 3 })
    expect(r.stoppedBy).toBe('limit')
    expect(r.calls).toHaveLength(3)
  })
})

describe('calculator', () => {
  it('evaluates and rejects', () => {
    expect(evaluate('(12.5*4)/3 - 2^3')).toBeCloseTo(8.6667, 3)
    expect(evaluate('-2+ 7 % 4')).toBe(1)
    expect(() => evaluate('alert(1)')).toThrow()
    expect(() => evaluate('1/0')).toThrow()
  })
})
