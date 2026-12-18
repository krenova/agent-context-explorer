import { describe, expect, it } from 'vitest'
import { systemFor } from '../agents/build'
import { specFromGraph } from '../setup/derive'
import { sampleGraph } from '../setup/sample'
import { FORMAT_HINT } from '../setup/types'
import { normaliseMath } from '../../shared/markdown/Markdown'

describe('markdown answers', () => {
  it('turns \\( \\) and \\[ \\] maths into dollar maths, but not inside code', () => {
    expect(normaliseMath('Area \\(\\pi r^2\\).')).toBe('Area $\\pi r^2$.')
    expect(normaliseMath('\\[ x = 1 \\]')).toBe('\n$$\nx = 1\n$$\n')
    expect(normaliseMath('`\\(a\\)` and\n```\n\\[b\\]\n```')).toBe('`\\(a\\)` and\n```\n\\[b\\]\n```')
  })
  it('adds the formatting hint to the orchestrator only, and can be switched off', () => {
    const spec = specFromGraph(sampleGraph())!
    expect(systemFor(spec)).toContain(FORMAT_HINT)
    expect(systemFor(spec.subagents[0])).not.toContain(FORMAT_HINT)
    const off = specFromGraph(sampleGraph().map((n) => (n.kind === 'orch' ? { ...n, formatHint: false } : n)))!
    expect(systemFor(off)).not.toContain(FORMAT_HINT)
  })
})
