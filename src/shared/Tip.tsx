import { useEffect, useId, useRef, useState } from 'react'

/** A small ⓘ next to an option. Hover, tap or press Enter on it to read more; Escape or a click elsewhere closes it.
 *  It is a span with role="button" (not a <button>) so it can sit inside a <label> without stealing the label's click. */
export function Tip({ children, label = 'More about this option' }: { children: React.ReactNode; label?: string }) {
  const [open, setOpen] = useState(false)
  const [pinned, setPinned] = useState(false)
  const [pos, setPos] = useState({ top: 0, left: 0 })
  const ref = useRef<HTMLSpanElement>(null)
  // Fixed to the window and kept on screen, so a tip near a panel's edge or on a phone is never cut off.
  const place = () => {
    const r = ref.current?.getBoundingClientRect()
    if (!r) return
    const w = Math.min(288, window.innerWidth - 16)
    setPos({ top: r.bottom + 6, left: Math.max(8, Math.min(r.left + r.width / 2 - w / 2, window.innerWidth - w - 8)) })
  }
  const show = () => { place(); setOpen(true) }
  const id = useId()

  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) { setOpen(false); setPinned(false) } }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); setPinned(false) } }
    const onScroll = () => { setOpen(false); setPinned(false) }
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey, true)
    document.addEventListener('scroll', onScroll, true)
    return () => { document.removeEventListener('pointerdown', onDown); document.removeEventListener('keydown', onKey, true); document.removeEventListener('scroll', onScroll, true) }
  }, [open])

  const toggle = (e: React.SyntheticEvent) => { e.preventDefault(); e.stopPropagation(); place(); setPinned(!pinned); setOpen(!pinned) }
  return (
    <span ref={ref} className="relative inline-flex align-middle normal-case tracking-normal"
      onMouseEnter={show} onMouseLeave={() => { if (!pinned) setOpen(false) }}>
      <span role="button" tabIndex={0} aria-label={label} aria-expanded={open} aria-describedby={open ? id : undefined}
        className="ml-1.5 grid h-4 w-4 cursor-help place-items-center rounded-full border border-zinc-300 text-[10px] font-bold text-zinc-500 dark:border-zinc-600 hover:bg-zinc-100 hover:text-zinc-700 focus-visible:outline-2 focus-visible:outline-indigo-500 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
        onClick={toggle} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') toggle(e) }}>
        i
      </span>
      {open && (
        <span id={id} role="tooltip" onClick={(e) => { e.preventDefault(); e.stopPropagation() }}
          style={{ top: pos.top, left: pos.left, width: Math.min(288, window.innerWidth - 16) }}
          className="fixed z-[60] rounded-xl border border-zinc-200 bg-white p-3 text-left text-xs leading-relaxed font-normal text-zinc-700 shadow-lg dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300">
          {children}
        </span>
      )}
    </span>
  )
}
