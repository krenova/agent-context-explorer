// Knowledge bases: documents the user uploads, searched in the browser with BM25 keyword scoring.
import type { KbDoc } from '../setup/types'

export interface Passage { source: string; text: string; score: number }

const STOP = new Set('a an the and or of to in on for is are was were be it this that with as at by from'.split(' '))
const tokens = (s: string) => s.toLowerCase().match(/[a-z0-9]+/g)?.filter((w) => !STOP.has(w)) ?? []

/** Splits a document into passages of up to ~600 characters, on paragraph and sentence boundaries. */
export function chunk(doc: KbDoc, max = 600): { source: string; text: string }[] {
  const out: { source: string; text: string }[] = []
  for (const para of doc.text.split(/\n\s*\n/)) {
    let cur = ''
    for (const sentence of para.split(/(?<=[.!?])\s+/)) {
      if (cur && cur.length + sentence.length > max) { out.push({ source: doc.name, text: cur.trim() }); cur = '' }
      cur += (cur ? ' ' : '') + sentence
    }
    if (cur.trim()) out.push({ source: doc.name, text: cur.trim() })
  }
  return out
}

export function search(docs: KbDoc[], query: string, topK = 3): Passage[] {
  const chunks = docs.flatMap((d) => chunk(d))
  if (!chunks.length) return []
  const toks = chunks.map((c) => tokens(c.text))
  const avg = toks.reduce((n, t) => n + t.length, 0) / chunks.length || 1
  const df = new Map<string, number>()
  for (const t of toks) for (const w of new Set(t)) df.set(w, (df.get(w) ?? 0) + 1)
  const q = [...new Set(tokens(query))]
  const k1 = 1.5
  const b = 0.75
  return chunks
    .map((c, i) => {
      const tf = new Map<string, number>()
      for (const w of toks[i]) tf.set(w, (tf.get(w) ?? 0) + 1)
      let score = 0
      for (const w of q) {
        const f = tf.get(w)
        if (!f) continue
        const n = df.get(w) ?? 0
        const idf = Math.log(1 + (chunks.length - n + 0.5) / (n + 0.5))
        score += idf * ((f * (k1 + 1)) / (f + k1 * (1 - b + (b * toks[i].length) / avg)))
      }
      return { source: c.source, text: c.text, score }
    })
    .filter((p) => p.score > 0)
    .sort((a, b2) => b2.score - a.score)
    .slice(0, topK)
}

export function formatPassages(ps: Passage[]): string {
  return ps.length ? ps.map((p, i) => `[${i + 1}] (${p.source}) ${p.text}`).join('\n\n') : 'No relevant passages found.'
}
