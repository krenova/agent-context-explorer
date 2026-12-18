// A small MCP client for the Streamable HTTP transport, written by hand so that every
// JSON-RPC message can be shown in the inspector. Supports the calls the explorer needs:
// initialize, tools/list and tools/call.

export const MCP_PROTOCOL_VERSION = '2025-06-18'

export interface McpTool {
  name: string
  description?: string
  inputSchema: Record<string, unknown>
}

export interface McpExchange {
  method: string
  request: unknown
  response: unknown
  status: number
  durationMs: number
}

export interface McpToolResult {
  text: string
  isError: boolean
  raw: unknown
}

export class McpError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'McpError'
  }
}

export class McpClient {
  readonly url: string
  private sessionId: string | null = null
  private nextId = 1
  private fetchImpl: typeof fetch
  /** Every request and response, in order, for the inspector. */
  readonly log: McpExchange[] = []
  serverInfo: unknown = null

  constructor(url: string, fetchImpl: typeof fetch = (...a) => fetch(...a)) {
    this.url = url
    this.fetchImpl = fetchImpl
  }

  async connect(): Promise<void> {
    const res = await this.rpc('initialize', {
      protocolVersion: MCP_PROTOCOL_VERSION,
      capabilities: {},
      clientInfo: { name: 'agent-context-explorer', version: '0.1.0' },
    })
    this.serverInfo = res
    await this.notify('notifications/initialized')
  }

  async listTools(): Promise<McpTool[]> {
    const tools: McpTool[] = []
    let cursor: string | undefined
    do {
      const res = (await this.rpc('tools/list', cursor ? { cursor } : {})) as { tools?: McpTool[]; nextCursor?: string }
      tools.push(...(res.tools ?? []))
      cursor = res.nextCursor
    } while (cursor)
    return tools
  }

  async callTool(name: string, args: Record<string, unknown>): Promise<McpToolResult> {
    const res = (await this.rpc('tools/call', { name, arguments: args })) as {
      content?: { type: string; text?: string }[]
      structuredContent?: unknown
      isError?: boolean
    }
    const text = (res.content ?? [])
      .map((c) => (c.type === 'text' ? c.text ?? '' : `[${c.type} content]`))
      .join('\n') || (res.structuredContent ? JSON.stringify(res.structuredContent) : '')
    return { text, isError: !!res.isError, raw: res }
  }

  private headers(): Record<string, string> {
    const h: Record<string, string> = {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
    }
    if (this.sessionId) {
      h['mcp-session-id'] = this.sessionId
      h['mcp-protocol-version'] = MCP_PROTOCOL_VERSION
    }
    return h
  }

  private async post(body: unknown): Promise<Response> {
    try {
      return await this.fetchImpl(this.url, { method: 'POST', headers: this.headers(), body: JSON.stringify(body) })
    } catch {
      throw new McpError('Could not reach the MCP server. Check the URL; if it is right, the server probably does not allow calls from a web page (CORS).')
    }
  }

  private async notify(method: string): Promise<void> {
    const body = { jsonrpc: '2.0', method }
    const t0 = performance.now()
    const res = await this.post(body)
    this.log.push({ method, request: body, response: null, status: res.status, durationMs: Math.round(performance.now() - t0) })
  }

  private async rpc(method: string, params: unknown): Promise<unknown> {
    const id = this.nextId++
    const body = { jsonrpc: '2.0', id, method, params }
    const t0 = performance.now()
    const res = await this.post(body)
    const sid = res.headers.get('mcp-session-id')
    if (sid) this.sessionId = sid
    const text = await res.text()
    const msg = parseBody(text, res.headers.get('content-type') ?? '', id)
    this.log.push({ method, request: body, response: msg ?? text, status: res.status, durationMs: Math.round(performance.now() - t0) })
    if (!res.ok && !msg) throw new McpError(`${res.status}: ${text.slice(0, 200) || res.statusText}`)
    if (!msg) throw new McpError(`No JSON-RPC reply to ${method}`)
    if (msg.error) throw new McpError(`${method}: ${msg.error.message ?? JSON.stringify(msg.error)}`)
    return msg.result
  }
}

interface RpcReply { id?: number; result?: unknown; error?: { message?: string } }

/** The server may answer with plain JSON or with a short SSE stream; find the reply with our id. */
export function parseBody(text: string, contentType: string, id: number): RpcReply | null {
  const candidates: unknown[] = []
  if (contentType.includes('text/event-stream')) {
    for (const event of text.split(/\r?\n\r?\n/)) {
      const data = event.split(/\r?\n/).filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trimStart()).join('\n')
      if (data) try { candidates.push(JSON.parse(data)) } catch { /* skip */ }
    }
  } else if (text) {
    try { const j: unknown = JSON.parse(text); candidates.push(...(Array.isArray(j) ? j : [j])) } catch { return null }
  }
  const found = candidates.find((c) => c && typeof c === 'object' && (c as RpcReply).id === id)
  return (found as RpcReply) ?? null
}
