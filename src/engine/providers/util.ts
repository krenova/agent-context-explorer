export function joinUrl(base: string, path: string): string {
  return base.replace(/\/+$/, '') + path
}

/** Tool arguments arrive as a JSON string in the OpenAI format; models sometimes send invalid JSON. */
export function parseArgs(raw: string): Record<string, unknown> {
  if (!raw) return {}
  try {
    const v: unknown = JSON.parse(raw)
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : { value: v }
  } catch {
    return { _invalid_json: raw }
  }
}
