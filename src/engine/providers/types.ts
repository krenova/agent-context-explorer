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
  /** OpenAI format: where the reasoning came from, so it can be sent back the same way. */
  field?: 'reasoning_content' | 'reasoning'
  /** OpenRouter: `reasoning_details` exactly as received; must be sent back unchanged with tool calls. */
  details?: unknown[]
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

export type ThinkingMode = 'adaptive' | 'enabled' | 'disabled'
export type Effort = 'low' | 'medium' | 'high' | 'max'

export interface ModelSettings {
  maxTokens?: number
  temperature?: number
  /** Anthropic format: `thinking.type` (MiniMax: adaptive, enabled or disabled). Omitted = provider default. */
  thinking?: ThinkingMode
  /**
   * Anthropic format: `thinking.display`. Recent Claude models default to "omitted" (thinking blocks arrive empty),
   * so the app asks for "summarized" to have readable thinking to show.
   */
  thinkingDisplay?: 'summarized' | 'omitted'
  /** Anthropic format: `output_config.effort`. OpenAI format: `reasoning_effort`. Omitted = provider default. */
  effort?: Effort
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

/**
 * Which headers the Anthropic format sends.
 * - standard: x-api-key + anthropic-version (+ the browser-access header). What Anthropic wants.
 * - bearer: only content-type and Authorization: Bearer. Needed for MiniMax, whose CORS rules
 *   let a web page send nothing else.
 */
export type HeaderStyle = 'standard' | 'bearer'

/** How the OpenAI format asks for a reasoning level: `reasoning_effort: "high"` (OpenAI, MiniMax) or `reasoning: {effort: "high"}` (OpenRouter). */
export type EffortParam = 'reasoning_effort' | 'reasoning'

export interface Connection {
  protocol: Protocol
  /** e.g. https://api.openai.com/v1 or https://api.anthropic.com */
  baseUrl: string
  apiKey: string
  headerStyle?: HeaderStyle
  effortParam?: EffortParam
  /** Ask for a streamed response when the app shows the answer live. Default true. */
  stream?: boolean
}

export interface ProtocolAdapter {
  protocol: Protocol
  toWire(conn: Connection, req: ModelRequest): WireRequest
  fromWire(json: unknown): ModelResponse
}
