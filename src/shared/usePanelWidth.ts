import { useCallback, useState } from 'react'

/** A panel width in pixels that is clamped and remembered between visits. */
export function usePanelWidth(key: string, initial: number, min: number, max: number) {
  const [width, setWidthState] = useState(() => {
    const saved = Number(localStorage.getItem(key))
    return Number.isFinite(saved) && saved >= min && saved <= max ? saved : initial
  })
  const setWidth = useCallback((w: number) => {
    const v = Math.round(Math.min(max, Math.max(min, w)))
    setWidthState(v)
    localStorage.setItem(key, String(v))
  }, [key, min, max])
  const reset = useCallback(() => setWidth(initial), [setWidth, initial])
  return { width, setWidth, reset }
}
