import { useId } from 'react'

/** The Leafy Grow leaf mark: three leaves over a line of soil. */
export function LeafMark({ size = 40 }: { size?: number }) {
  // Gradient ids must be plain letters and digits to work inside url(#…).
  const id = 'lm' + useId().replace(/[^a-zA-Z0-9]/g, '')
  return (
    <svg className="leaf-mark" viewBox="0 0 200 200" width={size} height={size} aria-hidden="true">
      <defs>
        <linearGradient id={`${id}c`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#3f9a45" />
          <stop offset="1" stopColor="#1d5e23" />
        </linearGradient>
        <linearGradient id={`${id}s`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#a8d672" />
          <stop offset="1" stopColor="#6aa84a" />
        </linearGradient>
      </defs>
      {/* side leaves */}
      <path d="M100 166C56 164 14 124 8 60c46 6 82 40 92 106Z" fill={`url(#${id}s)`} stroke="#fff" strokeWidth="5" strokeLinejoin="round" />
      <path d="M100 166c44-2 86-42 92-106-46 6-82 40-92 106Z" fill={`url(#${id}s)`} stroke="#fff" strokeWidth="5" strokeLinejoin="round" />
      <path d="M92 156C70 124 44 96 22 74M108 156c22-32 48-60 70-82" stroke="#e4f2d6" strokeWidth="3" strokeLinecap="round" fill="none" opacity="0.7" />
      {/* centre leaf */}
      <path d="M100 6c44 34 58 98 0 164C42 104 56 40 100 6Z" fill={`url(#${id}c)`} stroke="#fff" strokeWidth="6" strokeLinejoin="round" />
      <path
        d="M100 34v128M100 70 84 54M100 70l16-16M100 96 80 78M100 96l20-18M100 122 80 104M100 122l20-18"
        stroke="#d6ebc8"
        strokeWidth="4"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
      {/* soil */}
      <path d="M30 190q70-14 140 0" stroke="#8b6a3e" strokeWidth="7" strokeLinecap="round" fill="none" />
    </svg>
  )
}

/** Full logo: mark, "Leafy Grow" and the tagline. `onPhoto` uses light colours for the hero. */
export function Logo({ onPhoto = false, tagline = true }: { onPhoto?: boolean; tagline?: boolean }) {
  return (
    <span className={`logo${onPhoto ? ' on-photo' : ''}`}>
      <LeafMark size={onPhoto ? 84 : 44} />
      <span className="logo-words">
        <span className="logo-name">
          <em>Leafy</em> <b>Grow</b>
        </span>
        {tagline && <span className="logo-tag">Fresh lettuce · Grown with care</span>}
      </span>
    </span>
  )
}
