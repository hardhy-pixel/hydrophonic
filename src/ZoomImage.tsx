import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'

const MIN = 1
const MAX = 5
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n))

interface View {
  scale: number
  x: number // translate, px, of the image centre from the stage centre
  y: number
}

/**
 * A photo you can zoom: pinch or mouse wheel, double-tap / double-click, or the + and − buttons.
 * Drag to move around when zoomed in; swipe left or right at normal size to change photo.
 * Remount it (key) for each photo so the zoom starts fresh.
 */
export function ZoomImage({
  src,
  alt,
  width,
  height,
  onSwipe,
}: {
  src: string
  alt: string
  width: number
  height: number
  onSwipe?: (dir: 'left' | 'right') => void
}) {
  const stage = useRef<HTMLDivElement>(null)
  const [view, setView] = useState<View>({ scale: 1, x: 0, y: 0 })
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const gesture = useRef<{ startX: number; startY: number; dist?: number; moved: boolean; lastTap: number }>({
    startX: 0,
    startY: 0,
    moved: false,
    lastTap: 0,
  })

  // Keep the picture covering the stage: no panning past its edges.
  function bounded(v: View): View {
    const el = stage.current
    const img = el?.querySelector('img')
    if (!el || !img) return v
    const scale = clamp(v.scale, MIN, MAX)
    const maxX = Math.max(0, (img.clientWidth * scale - el.clientWidth) / 2)
    const maxY = Math.max(0, (img.clientHeight * scale - el.clientHeight) / 2)
    return { scale, x: clamp(v.x, -maxX, maxX), y: clamp(v.y, -maxY, maxY) }
  }

  /** Zoom by `factor`, keeping the point under (px, py) (stage coordinates from its centre) still. */
  function zoomBy(factor: number, px = 0, py = 0) {
    setView((v) => {
      const s = clamp(v.scale * factor, MIN, MAX)
      const k = s / v.scale
      return bounded({ scale: s, x: px - (px - v.x) * k, y: py - (py - v.y) * k })
    })
  }

  function fromCentre(clientX: number, clientY: number) {
    const r = stage.current!.getBoundingClientRect()
    return { px: clientX - r.left - r.width / 2, py: clientY - r.top - r.height / 2 }
  }

  // Mouse wheel zooms; a native listener so the page doesn't scroll at the same time.
  useEffect(() => {
    const el = stage.current
    if (!el) return
    function onWheel(e: WheelEvent) {
      e.preventDefault()
      const { px, py } = fromCentre(e.clientX, e.clientY)
      zoomBy(e.deltaY < 0 ? 1.2 : 1 / 1.2, px, py)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  })

  function onPointerDown(e: ReactPointerEvent) {
    stage.current?.setPointerCapture(e.pointerId)
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    const g = gesture.current
    if (pointers.current.size === 1) {
      g.startX = e.clientX
      g.startY = e.clientY
      g.moved = false
    } else if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()]
      g.dist = Math.hypot(a.x - b.x, a.y - b.y)
      g.moved = true
    }
  }

  function onPointerMove(e: ReactPointerEvent) {
    const prev = pointers.current.get(e.pointerId)
    if (!prev) return
    const g = gesture.current
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (pointers.current.size === 2 && g.dist) {
      const [a, b] = [...pointers.current.values()]
      const dist = Math.hypot(a.x - b.x, a.y - b.y)
      const { px, py } = fromCentre((a.x + b.x) / 2, (a.y + b.y) / 2)
      zoomBy(dist / g.dist, px, py)
      g.dist = dist
      return
    }
    if (Math.hypot(e.clientX - g.startX, e.clientY - g.startY) > 6) g.moved = true
    if (view.scale > 1) {
      setView((v) => bounded({ ...v, x: v.x + e.clientX - prev.x, y: v.y + e.clientY - prev.y }))
    }
  }

  function onPointerUp(e: ReactPointerEvent) {
    const g = gesture.current
    pointers.current.delete(e.pointerId)
    if (pointers.current.size > 0) return
    g.dist = undefined
    const dx = e.clientX - g.startX
    const dy = e.clientY - g.startY
    if (view.scale === 1 && g.moved && Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) {
      onSwipe?.(dx < 0 ? 'left' : 'right')
      return
    }
    if (!g.moved) {
      // Double tap / double click: zoom in there, or back out.
      const now = Date.now()
      if (now - g.lastTap < 300) {
        const { px, py } = fromCentre(e.clientX, e.clientY)
        if (view.scale > 1) setView({ scale: 1, x: 0, y: 0 })
        else zoomBy(2.5, px, py)
        g.lastTap = 0
      } else g.lastTap = now
    }
  }

  function fullScreen() {
    const el = stage.current?.parentElement
    if (!el) return
    if (document.fullscreenElement) void document.exitFullscreen()
    else void el.requestFullscreen?.()
  }

  const zoomed = view.scale > 1
  return (
    <div className="zoom">
      <div
        ref={stage}
        className={`zoom-stage${zoomed ? ' zoomed' : ''}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        <img
          src={src}
          alt={alt}
          width={width}
          height={height}
          draggable={false}
          style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }}
        />
      </div>
      <div className="zoom-controls" aria-label="Zoom">
        <button type="button" onClick={() => zoomBy(1 / 1.5)} disabled={view.scale <= MIN} aria-label="Zoom out">
          −
        </button>
        <button type="button" className="zoom-level" onClick={() => setView({ scale: 1, x: 0, y: 0 })} aria-label="Fit to screen">
          {Math.round(view.scale * 100)}%
        </button>
        <button type="button" onClick={() => zoomBy(1.5)} disabled={view.scale >= MAX} aria-label="Zoom in">
          +
        </button>
        {document.fullscreenEnabled && (
          <button type="button" onClick={fullScreen} aria-label="Full screen">
            ⛶
          </button>
        )}
      </div>
    </div>
  )
}
