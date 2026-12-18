import { useEffect, useState } from 'react'

export type ThemeChoice = 'light' | 'dark' | 'auto'
export type Accent = 'indigo' | 'blue' | 'teal' | 'rose'
export type TextSize = 'small' | 'medium' | 'large'

export const ACCENTS: { id: Accent; label: string; hex: string }[] = [
  { id: 'indigo', label: 'Indigo', hex: '#6366f1' },
  { id: 'blue', label: 'Blue', hex: '#3b82f6' },
  { id: 'teal', label: 'Teal', hex: '#0d9488' },
  { id: 'rose', label: 'Rose', hex: '#f43f5e' },
]
const SIZES: Record<TextSize, number> = { small: 14, medium: 16, large: 19 }

const read = <T extends string>(key: string, ok: readonly T[], fallback: T): T => {
  const v = localStorage.getItem(key) as T | null
  return v && ok.includes(v) ? v : fallback
}

/** Theme, accent colour and text size. Saved on this device and applied to the whole page. */
export function useAppearance() {
  const [theme, setTheme] = useState<ThemeChoice>(() => read('ace-theme', ['light', 'dark', 'auto'] as const, 'auto'))
  const [accent, setAccent] = useState<Accent>(() => read('ace-accent', ['indigo', 'blue', 'teal', 'rose'] as const, 'indigo'))
  const [size, setSize] = useState<TextSize>(() => read('ace-text', ['small', 'medium', 'large'] as const, 'medium'))

  useEffect(() => {
    localStorage.setItem('ace-theme', theme)
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const apply = () => {
      const dark = theme === 'dark' || (theme === 'auto' && mq.matches)
      document.documentElement.classList.toggle('dark', dark)
      document.documentElement.style.colorScheme = dark ? 'dark' : 'light'
    }
    apply()
    mq.addEventListener('change', apply)
    return () => mq.removeEventListener('change', apply)
  }, [theme])
  useEffect(() => {
    localStorage.setItem('ace-accent', accent)
    if (accent === 'indigo') delete document.documentElement.dataset.accent
    else document.documentElement.dataset.accent = accent
  }, [accent])
  useEffect(() => {
    localStorage.setItem('ace-text', size)
    document.documentElement.style.fontSize = `${SIZES[size]}px`
  }, [size])

  return { theme, setTheme, accent, setAccent, size, setSize }
}
export type Appearance = ReturnType<typeof useAppearance>

/** The current accent as a hex colour, for places that need a plain colour value (canvas arrows). */
export function useAccentHex() {
  const get = () => ACCENTS.find((a) => a.id === (document.documentElement.dataset.accent ?? 'indigo'))?.hex ?? ACCENTS[0].hex
  const [hex, setHex] = useState(get)
  useEffect(() => {
    const o = new MutationObserver(() => setHex(get()))
    o.observe(document.documentElement, { attributes: true, attributeFilter: ['data-accent'] })
    return () => o.disconnect()
  }, [])
  return hex
}
