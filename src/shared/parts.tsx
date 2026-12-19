// Part colours (defined in index.css, rules in STYLE.md). A part's colour only ever appears as a small
// dot or a thin edge; the response uses the accent, because it is what the model itself produces.
export type PartId = 'system' | 'tools' | 'skills' | 'memory' | 'knowledge' | 'agents' | 'hooks' | 'mcp' | 'user' | 'response'

export const PART_BG: Record<PartId, string> = {
  system: 'bg-part-system',
  tools: 'bg-part-tools',
  skills: 'bg-part-skills',
  memory: 'bg-part-memory',
  knowledge: 'bg-part-knowledge',
  agents: 'bg-part-agents',
  hooks: 'bg-part-hooks',
  mcp: 'bg-part-mcp',
  user: 'bg-part-user dark:bg-zinc-400',
  response: 'bg-indigo-500',
}

export function PartDot({ part, className = '' }: { part: PartId; className?: string }) {
  return <span aria-hidden className={`inline-block h-2 w-2 shrink-0 rounded-full ${PART_BG[part]} ${className}`} />
}
