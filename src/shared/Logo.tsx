// The app's icon: three bars, like the parts of a request stacked in the inspector.
// The same drawing is in public/favicon.svg (tab icon) and the PNG icons beside it.
export function Logo({ size = 28, className = '' }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden className={`shrink-0 ${className}`}>
      <rect width="64" height="64" rx="14" className="fill-indigo-600 dark:fill-indigo-500" />
      <g fill="#fff">
        <rect x="13" y="13" width="38" height="9" rx="3" /><rect x="13" y="27.5" width="38" height="9" rx="3" /><rect x="13" y="42" width="24" height="9" rx="3" />
      </g>
    </svg>
  )
}
