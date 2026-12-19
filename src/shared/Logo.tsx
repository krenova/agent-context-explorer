import { useId } from 'react'

// The app's icon: three bars, like the parts of a request stacked in the inspector, on a brushed graphite
// tile. The dot after the short bar is the accent colour, so it follows the accent setting.
// The same drawing is in public/favicon.svg (tab icon) and the PNG icons beside it.
export function Logo({ size = 28, className = '' }: { size?: number; className?: string }) {
  const id = useId().replace(/:/g, '')
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden className={`shrink-0 ${className}`}>
      <defs>
        <linearGradient id={`${id}g`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#52525B" /><stop offset=".55" stopColor="#27272A" /><stop offset="1" stopColor="#18181B" />
        </linearGradient>
        <linearGradient id={`${id}s`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity=".18" /><stop offset=".5" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <pattern id={`${id}b`} width="64" height="2" patternUnits="userSpaceOnUse"><rect width="64" height="1" fill="#fff" fillOpacity=".035" /></pattern>
      </defs>
      <rect width="64" height="64" rx="14" fill={`url(#${id}g)`} />
      <rect width="64" height="64" rx="14" fill={`url(#${id}b)`} />
      <rect x=".5" y=".5" width="63" height="63" rx="13.5" fill={`url(#${id}s)`} stroke="#fff" strokeOpacity=".12" />
      <g fill="#FAFAFA">
        <rect x="13" y="13" width="38" height="9" rx="3" /><rect x="13" y="27.5" width="38" height="9" rx="3" /><rect x="13" y="42" width="24" height="9" rx="3" />
      </g>
      <circle cx="46.5" cy="46.5" r="4.5" className="fill-indigo-400" />
    </svg>
  )
}
