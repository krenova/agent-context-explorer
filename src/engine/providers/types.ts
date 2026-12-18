// Provider-neutral types. The agent loop and the inspector only use these;
// each protocol adapter translates them to and from its own wire format.

export type Protocol = 'openai-chat' | 'anthropic-messages'

export interface TextPart {
  type: 'text'
  text: string
}
export interface ThinkingPart {
  type: 'thinking'
  text: string
  /** Anthropic signature; must be sent back unchanged with tool use. */
  signature?: string
}
export interface ToolCallPart {
  type: 'tool_call'
  id: string
  name: string
  args: Record<string, unknown>
  /** The arguments string exactly as the model produced it (OpenAI format). */
  rawArgs?: string
}
export interface ToolResultPart {
  type: 'tool_result'
  callId: string
  content: string
  isError?: boolean
}

export type Message =
  | { role: 'user'; parts: (TextPart | ToolResultPart)[] }
  | { role: 'assistant'; parts: (TextPart | ThinkingPart | ToolCallPart)[] }

export interface ToolDef {
  name: string
  description: string
  /** JSON Schema for the arguments object. */
  parameters: Record<string, unknown>
}

export interface ModelSettings {
  maxTokens?: number
  temperature?: number
}

export interface ModelRequest {
  model: string
  system?: string
  messages: Message[]
  tools?: ToolDef[]
  settings?: ModelSettings
}

export type FinishReason = 'stop' | 'tool_calls' | 'length' | 'other'

export interface Usage {
  inputTokens: number
  outputTokens: number
}

export interface ModelResponse {
  parts: (TextPart | ThinkingPart | ToolCallPart)[]
  finishReason: FinishReason
  rawFinishReason: string | null
  usage: Usage
  model: string
}

/** Exactly what goes over the wire. The inspector shows this as "exact as sent". */
export interface WireRequest {
  url: string
  headers: Record<string, string>
  body: Record<string, unknown>
}

export interface Connection {
  protocol: Protocol
  /** e.g. https://api.openai.com/v1 or https://api.anthropic.com */
  baseUrl: string
  apiKey: string
}

export interface ProtocolAdapter {
  protocol: Protocol
  toWire(conn: Connection, req: ModelRequest): WireRequest
  fromWire(json: unknown): ModelResponse
}
