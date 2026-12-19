import type { Preset } from '../../engine/samples/presets'

/** Shown above the chat when the session came from a built-in architecture: what to look for. */
export function LessonNotes({ preset, example, onArchitecture }: { preset: Preset; example: boolean; onArchitecture: () => void }) {
  return (
    <details open={example} className="card shrink-0 px-4 py-2 text-sm">
      <summary className="cursor-pointer py-1">
        <span className="text-[11px] font-bold uppercase tracking-[.08em] text-indigo-600 dark:text-indigo-400">{preset.level}</span>
        <span className="ml-2 font-semibold">{preset.name}</span>
        {example && <span className="ml-2 rounded bg-zinc-100 px-1.5 py-0.5 text-[11px] font-semibold text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">Recorded example, no API key used</span>}
        <span className="ml-2 text-xs text-zinc-500">What to look for</span>
      </summary>
      <ul className="mt-1 mb-2 list-disc space-y-1 pl-5 text-zinc-600 dark:text-zinc-400">
        {preset.lookFor.map((l) => <li key={l}>{l}</li>)}
      </ul>
      <p className="mb-1 text-xs text-zinc-500">
        {example ? 'Click an answer to open the inspector. ' : ''}
        <button className="font-semibold text-indigo-600 underline-offset-2 hover:underline dark:text-indigo-400" onClick={onArchitecture}>See the architecture</button>
      </p>
    </details>
  )
}
