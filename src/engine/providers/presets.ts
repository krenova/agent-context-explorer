import type { Protocol } from './types'

export interface ProviderPreset {
  id: string
  label: string
  protocol: Protocol
  baseUrl: string
  models: string[]
  keyHint: string
  note?: string
}

// Model names change often: these are suggestions, and the model field stays editable.
export const PRESETS: ProviderPreset[] = [
  {
    id: 'openai', label: 'OpenAI', protocol: 'openai-chat',
    baseUrl: 'https://api.openai.com/v1', models: ['gpt-4.1-mini', 'gpt-4.1'], keyHint: 'sk-...',
  },
  {
    id: 'anthropic', label: 'Anthropic', protocol: 'anthropic-messages',
    baseUrl: 'https://api.anthropic.com', models: ['claude-haiku-5-5', 'claude-sonnet-5-5'], keyHint: 'sk-ant-...',
  },
  {
    id: 'minimax-openai', label: 'MiniMax (OpenAI format)', protocol: 'openai-chat',
    baseUrl: 'https://api.minimax.io/v1', models: ['MiniMax-M4', 'MiniMax-M4-Highspeed'], keyHint: 'MiniMax API key',
    note: 'Reasoning comes back in reasoning_content and is sent back with tool calls.',
  },
  {
    id: 'minimax-anthropic', label: 'MiniMax (Anthropic format)', protocol: 'anthropic-messages',
    baseUrl: 'https://api.minimax.io/anthropic', models: ['MiniMax-M4', 'MiniMax-M4-Highspeed'], keyHint: 'MiniMax API key',
    note: 'Thinking blocks are kept in the history, as MiniMax requires.',
  },
  {
    id: 'custom', label: 'Custom (any compatible endpoint)', protocol: 'openai-chat',
    baseUrl: 'http://localhost:11434/v1', models: [], keyHint: 'optional for local servers',
    note: 'For OpenRouter, Ollama, LM Studio or a class proxy. Choose the format the endpoint speaks.',
  },
]
