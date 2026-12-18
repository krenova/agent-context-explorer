import { describe, expect, it } from 'vitest'
import { McpClient, parseBody } from '../mcp/client'

describe('MCP client', () => {
  it('initialises, keeps the session id, lists and calls tools (SSE replies)', async () => {
    const seen: { headers: Record<string, string>; body: any }[] = []
    const f = (async (_url: string, init: RequestInit) => {
      const body = JSON.parse(init.body as string)
      seen.push({ headers: init.headers as Record<string, string>, body })
      if (!('id' in body)) return new Response(null, { status: 202 })
      const result = body.method === 'initialize' ? { serverInfo: { name: 'swapi' } }
        : body.method === 'tools/list' ? { tools: [{ name: 'sw_search', inputSchema: { type: 'object' } }] }
        : { content: [{ type: 'text', text: 'Luke Skywalker' }] }
      const sse = `event: message\ndata: ${JSON.stringify({ jsonrpc: '2.0', id: body.id, result })}\n\n`
      return new Response(sse, { status: 200, headers: { 'content-type': 'text/event-stream', 'mcp-session-id': 'S1' } })
    }) as unknown as typeof fetch
    const c = new McpClient('https://swapi.build/mcp', f)
    await c.connect()
    const tools = await c.listTools()
    expect(tools.map((t) => t.name)).toEqual(['sw_search'])
    const r = await c.callTool('sw_search', { query: 'luke', resource: 'people' })
    expect(r.text).toBe('Luke Skywalker')
    expect(seen[1].body.method).toBe('notifications/initialized')
    expect(seen[2].headers['mcp-session-id']).toBe('S1')
    expect(c.log.map((l) => l.method)).toEqual(['initialize', 'notifications/initialized', 'tools/list', 'tools/call'])
  })

  it('parses plain JSON replies', () => {
    expect(parseBody('{"jsonrpc":"2.0","id":3,"result":{"ok":1}}', 'application/json', 3)?.result).toEqual({ ok: 1 })
  })
})
