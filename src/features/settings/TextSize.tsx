import { useEffect, useState } from 'react'

const SIZES = { small: 14, medium: 16, large: 19 } as const
type Size = keyof typeof SIZES
const KEY = 'ace-text'

function initial(): Size {
  const v = localStorage.getItem(KEY)
  return v === 'small' || v === 'large' ? v : 'medium'
}

/** Scales all text (the layout uses rem). Code and JSON blocks keep a fixed pixel size so they stay compact. */
export function TextSize() {
  const [size, setSize] = useState<Size>(initial)
  useEffect(() => {
    document.documentElement.style.fontSize = `${SIZES[size]}px`
    localStorage.setItem(KEY, size)
  }, [size])
  return (
    <div className="flex rounded-xl bg-zinc-100 p-1 dark:bg-zinc-800" role="group" aria-label="Text size">
      {(['small', 'medium', 'large'] as const).map((s, i) => (
        <button key={s} onClick={() => setSize(s)} aria-pressed={size === s} aria-label={`${s} text`}
          className={`rounded-lg px-2 py-1 font-semibold ${size === s ? 'bg-white shadow-sm dark:bg-zinc-950' : 'text-zinc-600 dark:text-zinc-400'}`}
          style={{ fontSize: 11 + i * 3 }}>A</button>
      ))}
    </div>
  )
}
