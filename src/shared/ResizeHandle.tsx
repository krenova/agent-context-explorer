import { useRef } from 'react'

interface Props {
  /** Current width of the panel to the right of the handle. */
  width: number
  onResize: (width: number) => void
  onReset: () => void
  label: string
}

/** A thin vertical bar. Dragging it left makes the panel on its right wider. Double-click resets; arrow keys nudge. */
export function ResizeHandle({ width, onResize, onReset, label }: Props) {
  const start = useRef<{ x: number; w: number } | null>(null)
  return (
    <div
      role="separator" aria-orientation="vertical" aria-label={label} tabIndex={0}
      title="Drag to resize. Double-click to reset."
      className="group -mx-4 flex w-4 shrink-0 cursor-col-resize touch-none items-stretch justify-center outline-none"
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); start.current = { x: e.clientX, w: width } }}
      onPointerMove={(e) => { if (start.current) onResize(start.current.w - (e.clientX - start.current.x)) }}
      onPointerUp={() => { start.current = null }}
      onPointerCancel={() => { start.current = null }}
      onDoubleClick={onReset}
      onKeyDown={(e) => {
        if (e.key === 'ArrowLeft') { e.preventDefault(); onResize(width + 24) }
        if (e.key === 'ArrowRight') { e.preventDefault(); onResize(width - 24) }
      }}
    >
      <div className="my-2 w-1 rounded-full bg-transparent group-hover:bg-zinc-300 group-focus-visible:bg-indigo-500 group-active:bg-indigo-500 dark:group-hover:bg-zinc-600" />
    </div>
  )
}
