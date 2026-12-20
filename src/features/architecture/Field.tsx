import { Tip } from '../../shared/Tip'

export function Field({ label, children, hint, tip }: { label: string; children: React.ReactNode; hint?: string; tip?: React.ReactNode }) {
  return (
    <label className="grid gap-1 text-sm">
      <span className="field-label flex items-center">{label}{tip && <Tip label={`About ${label}`}>{tip}</Tip>}</span>
      {children}
      {hint && <span className="text-xs text-zinc-500">{hint}</span>}
    </label>
  )
}
