import { useRef } from 'react'

/** A button that opens the browser's file picker and hands back the text of the chosen file. */
export function OpenFile({ label, accept = '.json,application/json', onText, className = 'btn-outline' }: {
  label: string; accept?: string; onText: (text: string, name: string) => void; className?: string
}) {
  const ref = useRef<HTMLInputElement>(null)
  return (
    <>
      <button className={className} onClick={() => ref.current?.click()}>{label}</button>
      <input ref={ref} type="file" accept={accept} hidden onChange={async (e) => {
        const f = e.target.files?.[0]
        e.target.value = ''
        if (f) onText(await f.text(), f.name)
      }} />
    </>
  )
}
