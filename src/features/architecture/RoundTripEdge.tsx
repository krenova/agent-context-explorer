import { EdgeLabelRenderer, type Edge, type EdgeProps } from '@xyflow/react'

/** A round trip between two nodes (task and result, call and result): two curved arrows, out on one side and back on
 *  the other, so it reads as a small loop. Workflow arrows stay single and straight-ish, so the two never look alike. */
export interface RoundTripData extends Record<string, unknown> {
  out: string
  back: string
  color: string
  showLabels: boolean
  labelColor: string
  labelBg: string
  dash?: string
  width: number
}
export type RoundTripFlowEdge = Edge<RoundTripData, 'roundtrip'>

const BOW = 22 // how far each curve bulges from the straight line
const SPLIT = 7 // how far apart the two ends sit on each node
const HEAD = 7

type P = { x: number; y: number }
const add = (a: P, b: P, k = 1): P => ({ x: a.x + b.x * k, y: a.y + b.y * k })

/** One curve from a to b bulging towards n, with its arrowhead at b and its label point. */
function curve(a: P, b: P, n: P) {
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
  const c = add(mid, n, BOW * 2)
  const d = { x: b.x - c.x, y: b.y - c.y }
  const len = Math.hypot(d.x, d.y) || 1
  const u = { x: d.x / len, y: d.y / len }
  const base = add(b, u, -HEAD * 1.4)
  const head = [b, add(base, { x: -u.y, y: u.x }, HEAD * 0.6), add(base, { x: u.y, y: -u.x }, HEAD * 0.6)]
  return {
    // Stop the line at the base of the arrowhead so the tip stays sharp.
    d: `M ${a.x} ${a.y} Q ${c.x} ${c.y} ${base.x} ${base.y}`,
    head: head.map((p) => `${p.x},${p.y}`).join(' '),
    label: { x: 0.25 * a.x + 0.5 * c.x + 0.25 * b.x, y: 0.25 * a.y + 0.5 * c.y + 0.25 * b.y },
  }
}

export function RoundTripEdge({ id, sourceX, sourceY, targetX, targetY, data }: EdgeProps<RoundTripFlowEdge>) {
  if (!data) return null
  const dx = targetX - sourceX, dy = targetY - sourceY
  const len = Math.hypot(dx, dy) || 1
  const n = { x: -dy / len, y: dx / len } // unit normal: "left" of the line from source to target
  const s = { x: sourceX, y: sourceY }, t = { x: targetX, y: targetY }
  const go = curve(add(s, n, SPLIT), add(t, n, SPLIT), n)
  const ret = curve(add(t, n, -SPLIT), add(s, n, -SPLIT), { x: -n.x, y: -n.y })
  const line = { stroke: data.color, strokeWidth: data.width, strokeDasharray: data.dash, fill: 'none' }
  const tag = (text: string, p: P) => (
    <div className="nodrag nopan pointer-events-none absolute rounded px-1 text-[11px] leading-4"
      style={{ transform: `translate(-50%, -50%) translate(${p.x}px, ${p.y}px)`, color: data.labelColor, background: data.labelBg }}>{text}</div>
  )
  return (
    <>
      <path id={`${id}-go`} className="react-flow__edge-path" d={go.d} style={line} />
      <polygon points={go.head} fill={data.color} />
      <path id={`${id}-back`} className="react-flow__edge-path" d={ret.d} style={line} />
      <polygon points={ret.head} fill={data.color} />
      {/* A wide invisible stroke makes the pair easy to hover and click. */}
      <path d={go.d} style={{ stroke: 'transparent', strokeWidth: 14, fill: 'none' }} />
      <path d={ret.d} style={{ stroke: 'transparent', strokeWidth: 14, fill: 'none' }} />
      {data.showLabels && (
        <EdgeLabelRenderer>
          {data.out && tag(data.out, go.label)}
          {data.back && tag(data.back, ret.label)}
        </EdgeLabelRenderer>
      )}
    </>
  )
}
