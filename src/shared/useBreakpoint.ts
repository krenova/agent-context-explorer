import { useEffect, useState } from 'react'

/** phone: under 768 px; tablet: under 1280 px (also small laptops); desktop: wider. Matches Tailwind's md and xl. */
export type Breakpoint = 'phone' | 'tablet' | 'desktop'

const QUERIES: [Breakpoint, string][] = [['phone', '(max-width: 767.98px)'], ['tablet', '(max-width: 1279.98px)']]
const current = (): Breakpoint => QUERIES.find(([, q]) => window.matchMedia(q).matches)?.[0] ?? 'desktop'

export function useBreakpoint(): Breakpoint {
  const [bp, setBp] = useState<Breakpoint>(current)
  useEffect(() => {
    const lists = QUERIES.map(([, q]) => window.matchMedia(q))
    const on = () => setBp(current())
    lists.forEach((l) => l.addEventListener('change', on))
    return () => lists.forEach((l) => l.removeEventListener('change', on))
  }, [])
  return bp
}
