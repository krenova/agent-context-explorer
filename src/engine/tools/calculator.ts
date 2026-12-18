import type { LoopTool } from '../loop'

/** A safe arithmetic evaluator (no eval): + - * / ^ % parentheses and decimals. */
export function evaluate(expr: string): number {
  const src = expr.replace(/\s+/g, '')
  let i = 0
  const peek = () => src[i]
  const eat = (c: string) => { if (src[i] === c) { i++; return true } return false }
  function primary(): number {
    if (eat('(')) { const v = add(); if (!eat(')')) throw new Error('missing )'); return v }
    if (eat('-')) return -primary()
    if (eat('+')) return primary()
    const m = /^\d*\.?\d+(e[+-]?\d+)?/i.exec(src.slice(i))
    if (!m) throw new Error(`unexpected "${peek() ?? 'end'}" at ${i}`)
    i += m[0].length
    return parseFloat(m[0])
  }
  function power(): number { const b = primary(); return eat('^') ? b ** power() : b }
  function mul(): number {
    let v = power()
    for (;;) {
      if (eat('*')) v *= power()
      else if (eat('/')) v /= power()
      else if (eat('%')) v %= power()
      else return v
    }
  }
  function add(): number {
    let v = mul()
    for (;;) {
      if (eat('+')) v += mul()
      else if (eat('-')) v -= mul()
      else return v
    }
  }
  const v = add()
  if (i !== src.length) throw new Error(`unexpected "${peek()}" at ${i}`)
  if (!Number.isFinite(v)) throw new Error('result is not a finite number')
  return v
}

export const calculator: LoopTool = {
  name: 'calculator',
  description: 'Evaluate an arithmetic expression. Supports + - * / ^ % and parentheses.',
  parameters: {
    type: 'object',
    properties: { expression: { type: 'string', description: 'e.g. (12.5 * 4) / 3' } },
    required: ['expression'],
  },
  async run(args) {
    return String(evaluate(String(args.expression ?? '')))
  },
}
