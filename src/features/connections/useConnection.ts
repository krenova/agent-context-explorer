import { useEffect, useState } from 'react'
import { PRESETS, type Protocol } from '../../engine/providers'

export interface ConnectionSettings {
  presetId: string
  protocol: Protocol
  baseUrl: string
  model: string
  apiKey: string
  rememberKey: boolean
}

const SETTINGS_KEY = 'ace-connection'
const KEY_KEY = 'ace-api-key'

function load(): ConnectionSettings {
  const p = PRESETS[0]
  const base: ConnectionSettings = { presetId: p.id, protocol: p.protocol, baseUrl: p.baseUrl, model: p.models[0] ?? '', apiKey: '', rememberKey: false }
  try {
    const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? 'null') as Partial<ConnectionSettings> | null
    const remembered = localStorage.getItem(KEY_KEY)
    return { ...base, ...saved, apiKey: remembered ?? sessionStorage.getItem(KEY_KEY) ?? '', rememberKey: remembered != null }
  } catch {
    return base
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
    if (p) setS((o) => ({ ...o, presetId: id, protocol: p.protocol, baseUrl: p.baseUrl, model: p.models[0] ?? o.model }))
  }
  return { s, set: (patch: Partial<ConnectionSettings>) => setS((o) => ({ ...o, ...patch })), choosePreset }
}
