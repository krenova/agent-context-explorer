import { useEffect, useState } from 'react'
import { PRESETS, type Effort, type EffortParam, type HeaderStyle, type ModelSettings, type Protocol, type ThinkingMode } from '../../engine/providers'

export interface ConnectionSettings {
  presetId: string
  protocol: Protocol
  baseUrl: string
  model: string
  apiKey: string
  rememberKey: boolean
  headerStyle: HeaderStyle
  effortParam: EffortParam
  /** The orchestrator's system instructions. */
  instructions: string
  /** Empty string = not sent (provider default). */
  maxTokens: string
  thinking: ThinkingMode | ''
  effort: Effort | ''
}

export const DEFAULT_INSTRUCTIONS =
  'You are a helpful assistant in a teaching demo. Use the calculator tool for any arithmetic and get_current_time for the date or time. Keep answers short.'

const SETTINGS_KEY = 'ace-connection'
const KEY_KEY = 'ace-api-key'

function load(): ConnectionSettings {
  const p = PRESETS[0]
  const base: ConnectionSettings = {
    presetId: p.id, protocol: p.protocol, baseUrl: p.baseUrl, model: p.models[0] ?? '', apiKey: '', rememberKey: false,
    headerStyle: p.headerStyle ?? 'standard', effortParam: p.effortParam ?? 'reasoning_effort', instructions: DEFAULT_INSTRUCTIONS, maxTokens: '', thinking: '', effort: '',
  }
  try {
    const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? 'null') as Partial<ConnectionSettings> | null
    const remembered = localStorage.getItem(KEY_KEY)
    const merged = { ...base, ...saved }
    // Settings saved by an older version have no header style: take it from the chosen preset.
    const preset = PRESETS.find((x) => x.id === merged.presetId)
    if (!saved?.headerStyle) merged.headerStyle = preset?.headerStyle ?? 'standard'
    if (!saved?.effortParam) merged.effortParam = preset?.effortParam ?? 'reasoning_effort'
    return { ...merged, apiKey: remembered ?? sessionStorage.getItem(KEY_KEY) ?? '', rememberKey: remembered != null }
  } catch {
    return base
  }
}

/** Turns the form values into request settings. Blank fields are left out so the provider default applies. */
export function toModelSettings(s: ConnectionSettings): ModelSettings {
  const n = parseInt(s.maxTokens, 10)
  return {
    ...(Number.isFinite(n) && n > 0 ? { maxTokens: n } : {}),
    ...(s.thinking ? { thinking: s.thinking } : {}),
    ...(s.effort ? { effort: s.effort } : {}),
  }
}

/** Settings live in localStorage; the key stays in this tab (sessionStorage) unless "remember" is ticked. */
export function useConnection() {
  const [s, setS] = useState<ConnectionSettings>(load)
  useEffect(() => {
    const { apiKey, ...rest } = s
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(rest))
    if (s.rememberKey) { localStorage.setItem(KEY_KEY, apiKey); sessionStorage.removeItem(KEY_KEY) }
    else { localStorage.removeItem(KEY_KEY); sessionStorage.setItem(KEY_KEY, apiKey) }
  }, [s])
  const choosePreset = (id: string) => {
    const p = PRESETS.find((x) => x.id === id)
    if (p) setS((o) => ({
      ...o, presetId: id, protocol: p.protocol, baseUrl: p.baseUrl, model: p.models[0] ?? o.model,
      headerStyle: p.headerStyle ?? 'standard', effortParam: p.effortParam ?? 'reasoning_effort',
    }))
  }
  return { s, set: (patch: Partial<ConnectionSettings>) => setS((o) => ({ ...o, ...patch })), choosePreset }
}
