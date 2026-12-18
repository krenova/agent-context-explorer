import { describe, expect, it } from 'vitest'
import { runAgent, type RunContext } from '../agents/build'
import { callModel, type Connection, type StreamDelta } from '../providers'
import { specFromGraph } from '../setup/derive'
import { sampleGraph } from '../setup/sample'
import { applyLive, emptyLive, liveStatus, type LiveEvent } from '../tracing/live'

const sse = (events: [string | null, unknown][], split = 7) => {
  const text = events.map(([e, d]) => `${e ? `event: ${e}\n` : ''}data: ${typeof d === 'string' ? d : JSON.stringify(d)}\n\n`).join('')
  // Deliver in small, awkward pieces so the parser has to handle split lines.
  const enc = new TextEncoder()
  const body = new ReadableStream<Uint8Array>({
    start(c) { for (let i = 0; i < text.length; i += split) c.enqueue(enc.encode(text.slice(i, i + split))); c.close() },
  })
  return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } })
}

describe('streaming', () => {
  it('OpenAI format: rebuilds the response and reports thinking, text and tool calls as they arrive', async () => {
    let sent: any
    const f = (async (_u: string, init: RequestInit) => {
      sent = JSON.parse(init.body as string)
      return sse([
        [null, { model: 'm', choices: [{ delta: { reasoning_content: 'Let me ' } }] }],
        [null, { choices: [{ delta: { reasoning_content: 'think.' } }] }],
        [null, { choices: [{ delta: { content: 'Checking.' } }] }],
        [null, { choices: [{ delta: { tool_calls: [{ index: 0, id: 'c1', function: { name: 'calculator', arguments: '{"expr' } }] } }] }],
        [null, { choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: 'ession":"1+1"}' } }] }, finish_reason: 'tool_calls' }] }],
        [null, { choices: [], usage: { prompt_tokens: 11, completion_tokens: 7 } }],
        [null, '[DONE]'],
      ])
    }) as unknown as typeof fetch
    const deltas: StreamDelta[] = []
    const conn: Connection = { protocol: 'openai-chat', baseUrl: 'https://x/v1', apiKey: 'k' }
    const rec = await callModel(conn, { model: 'm', messages: [] }, { fetchImpl: f, onDelta: (d) => deltas.push(d) })
    expect(sent.stream).toBe(true)
    expect(sent.stream_options).toEqual({ include_usage: true })
    expect(rec.streamEvents).toBe(6)
    expect(rec.response!.parts).toEqual([
      { type: 'thinking', text: 'Let me think.', field: 'reasoning_content' },
      { type: 'text', text: 'Checking.' },
      { type: 'tool_call', id: 'c1', name: 'calculator', args: { expression: '1+1' }, rawArgs: '{"expression":"1+1"}' },
    ])
    expect(rec.response!.usage).toEqual({ inputTokens: 11, outputTokens: 7 })
    expect(rec.response!.finishReason).toBe('tool_calls')
    expect(deltas.filter((d) => d.kind === 'thinking').map((d) => d.text).join('')).toBe('Let me think.')
    expect(deltas.some((d) => d.kind === 'text')).toBe(true)
  })

  it('Anthropic format: thinking with signature, text and tool input', async () => {
    const f = (async () => sse([
      ['message_start', { type: 'message_start', message: { model: 'claude', usage: { input_tokens: 20, output_tokens: 1 } } }],
      ['content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '' } }],
      ['content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: 'Hmm.' } }],
      ['content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'signature_delta', signature: 'sig' } }],
      ['content_block_stop', { type: 'content_block_stop', index: 0 }],
      ['content_block_start', { type: 'content_block_start', index: 1, content_block: { type: 'text', text: '' } }],
      ['content_block_delta', { type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: 'Hi' } }],
      ['content_block_stop', { type: 'content_block_stop', index: 1 }],
      ['content_block_start', { type: 'content_block_start', index: 2, content_block: { type: 'tool_use', id: 't1', name: 'calculator', input: {} } }],
      ['content_block_delta', { type: 'content_block_delta', index: 2, delta: { type: 'input_json_delta', partial_json: '{"expression":' } }],
      ['content_block_delta', { type: 'content_block_delta', index: 2, delta: { type: 'input_json_delta', partial_json: '"2*3"}' } }],
      ['content_block_stop', { type: 'content_block_stop', index: 2 }],
      ['message_delta', { type: 'message_delta', delta: { stop_reason: 'tool_use' }, usage: { output_tokens: 30 } }],
      ['message_stop', { type: 'message_stop' }],
    ], 5)) as unknown as typeof fetch
    const conn: Connection = { protocol: 'anthropic-messages', baseUrl: 'https://a', apiKey: 'k' }
    const rec = await callModel(conn, { model: 'claude', messages: [] }, { fetchImpl: f, onDelta: () => {} })
    expect(rec.wire.body.stream).toBe(true)
    expect(rec.response!.parts).toEqual([
      { type: 'thinking', text: 'Hmm.', signature: 'sig' },
      { type: 'text', text: 'Hi' },
      { type: 'tool_call', id: 't1', name: 'calculator', args: { expression: '2*3' } },
    ])
    expect(rec.response!.usage).toEqual({ inputTokens: 20, outputTokens: 30 })
    expect(rec.response!.finishReason).toBe('tool_calls')
  })

  it('reports an error event in the middle of a stream', async () => {
    const f = (async () => sse([
      ['message_start', { type: 'message_start', message: { model: 'c' } }],
      ['error', { type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } }],
    ])) as unknown as typeof fetch
    const rec = await callModel({ protocol: 'anthropic-messages', baseUrl: 'https://a', apiKey: 'k' }, { model: 'c', messages: [] }, { fetchImpl: f, onDelta: () => {} })
    expect(rec.error?.message).toBe('Overloaded')
  })

  it('falls back to plain JSON when the provider ignores the stream request', async () => {
    const f = (async () => new Response(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: 'ok' } }] }), { status: 200, headers: { 'content-type': 'application/json' } })) as unknown as typeof fetch
    const rec = await callModel({ protocol: 'openai-chat', baseUrl: 'https://x', apiKey: 'k' }, { model: 'm', messages: [] }, { fetchImpl: f, onDelta: () => {} })
    expect(rec.response!.parts).toEqual([{ type: 'text', text: 'ok' }])
    expect(rec.streamEvents).toBeUndefined()
  })

  it('does not stream when the connection turns it off', async () => {
    let sent: any
    const f = (async (_u: string, init: RequestInit) => { sent = JSON.parse(init.body as string); return new Response(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: 'ok' } }] })) }) as unknown as typeof fetch
    await callModel({ protocol: 'openai-chat', baseUrl: 'https://x', apiKey: 'k', stream: false }, { model: 'm', messages: [] }, { fetchImpl: f, onDelta: () => {} })
    expect(sent.stream).toBeUndefined()
  })
})

describe('readable thinking', () => {
  it('asks recent Claude models for summarized thinking, and leaves disabled alone', async () => {
    const bodies: any[] = []
    const f = (async (_u: string, init: RequestInit) => { bodies.push(JSON.parse(init.body as string)); return new Response(JSON.stringify({ content: [], stop_reason: 'end_turn' })) }) as unknown as typeof fetch
    const ant: Connection = { protocol: 'anthropic-messages', baseUrl: 'https://a', apiKey: 'k' }
    await callModel(ant, { model: 'c', messages: [], settings: { thinkingDisplay: 'summarized' } }, { fetchImpl: f })
    await callModel(ant, { model: 'c', messages: [], settings: { thinking: 'enabled', thinkingDisplay: 'summarized' } }, { fetchImpl: f })
    await callModel(ant, { model: 'c', messages: [], settings: { thinking: 'disabled', thinkingDisplay: 'summarized' } }, { fetchImpl: f })
    expect(bodies.map((b) => b.thinking)).toEqual([{ type: 'adaptive', display: 'summarized' }, { type: 'enabled', display: 'summarized' }, { type: 'disabled' }])
  })
})

describe('live steps', () => {
  it('lists delegation, the sub-agent tool call and the answer as they happen', async () => {
    const toolCall = (id: string, name: string, args: object) => ({ choices: [{ finish_reason: 'tool_calls', message: { content: null, tool_calls: [{ id, type: 'function', function: { name, arguments: JSON.stringify(args) } }] } }] })
    const say = (text: string) => ({ choices: [{ finish_reason: 'stop', message: { content: text } }] })
    const bodies = [toolCall('d1', 'maths_agent', { task: 'compute 6*7' }), toolCall('c1', 'calculator', { expression: '6*7' }), say('42'), say('The answer is 42.')]
    let n = 0
    const fetchImpl = (async () => new Response(JSON.stringify(bodies[n++]), { headers: { 'content-type': 'application/json' } })) as unknown as typeof fetch
    let live = emptyLive()
    const statuses: string[] = []
    const ctx: RunContext = {
      conn: { protocol: 'openai-chat', baseUrl: 'https://x', apiKey: 'k' }, model: 'm', fetchImpl, mcpPool: new Map(), taskMemory: new Map(),
      onCall: () => {}, warnings: [], onEvent: (e: LiveEvent) => { live = applyLive(live, e); statuses.push(liveStatus(live)) },
    }
    await runAgent(specFromGraph(sampleGraph())!, ctx, { history: [], userText: 'what is 6*7?' })
    expect(live.steps.map((s) => [s.kind, s.title, s.depth, s.status])).toEqual([
      ['delegate', 'Asked Maths agent', 0, 'done'],
      ['tool', 'Used Calculator', 1, 'done'],
    ])
    expect(live.steps[0].detail).toBe('compute 6*7')
    expect(live.steps[0].result).toBe('42')
    expect(live.steps[1].result).toBe('42')
    expect(statuses).toContain('Asking Maths agent…')
    expect(statuses).toContain('Using Calculator…')
  })

  it('collects streamed thinking into one step and keeps a remark made before a tool call', () => {
    let s = emptyLive()
    const meta = { agentId: 'o', agentName: 'Orchestrator', runId: 'o#1' }
    s = applyLive(s, { type: 'call_start', callId: 'o#1@0', meta })
    s = applyLive(s, { type: 'delta', callId: 'o#1@0', delta: { kind: 'thinking', text: 'Need ' } })
    expect(liveStatus(s)).toBe('Thinking…')
    s = applyLive(s, { type: 'delta', callId: 'o#1@0', delta: { kind: 'thinking', text: 'the time.' } })
    s = applyLive(s, { type: 'delta', callId: 'o#1@0', delta: { kind: 'text', text: 'Let me check.' } })
    expect(s.steps[0]).toMatchObject({ kind: 'thinking', detail: 'Need the time.', status: 'done' })
    expect(liveStatus(s)).toBe('Writing the answer…')
    s = applyLive(s, { type: 'call_end', callId: 'o#1@0', ok: true, toolCalls: 1 })
    expect(s.draft).toBe('')
    expect(s.steps[1]).toMatchObject({ kind: 'note', title: 'Let me check.' })
  })
})
