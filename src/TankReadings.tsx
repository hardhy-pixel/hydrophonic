import { useState } from 'react'
import type { ReadingKind, Reservoir } from './db'
import { formatDateTime, READING_KIND_LABEL, readingIssues, type KindedReading } from './logic'
import { Badge } from './ui'

// Tank readings in two kinds: the first check of a round (blue circles) and the reading taken
// after adding solution to correct it (orange diamonds). Shape as well as colour tells them apart.

const KINDS: ReadingKind[] = ['check', 'corrected']

/** The marker used for a kind, as a small inline symbol (legend, lists). */
export function KindMark({ kind }: { kind: ReadingKind }) {
  return (
    <svg className={`kind-mark ${kind}`} viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
      {kind === 'check' ? <circle cx="6" cy="6" r="5" /> : <path d="M6 0.5 11.5 6 6 11.5 0.5 6Z" />}
    </svg>
  )
}

const values = (r: KindedReading) =>
  [r.ph !== undefined && `pH ${r.ph}`, r.ec !== undefined && `EC ${r.ec}`, r.tempC !== undefined && `${r.tempC} °C`]
    .filter(Boolean)
    .join(' · ')

const time = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })

/** Today's first check and after-correction readings for one tank. */
export function TodayRound({
  res,
  first,
  corrected,
}: {
  res: Reservoir
  first?: KindedReading
  corrected?: KindedReading
}) {
  if (!first && !corrected) return <small>No reading today</small>
  const firstIssues = first ? readingIssues(first, res) : []
  return (
    <span className="round">
      {[first, corrected].map((r, i) => {
        const kind = KINDS[i]
        if (!r) {
          if (kind === 'corrected' && firstIssues.length > 0)
            return (
              <span key={kind} className="round-row">
                <KindMark kind={kind} />
                <span className="round-label">{READING_KIND_LABEL[kind]}</span>
                <span className="muted">not logged yet</span>
              </span>
            )
          return null
        }
        const issues = readingIssues(r, res)
        return (
          <span key={kind} className="round-row">
            <KindMark kind={kind} />
            <span className="round-label">
              {READING_KIND_LABEL[kind]} <small>{time(r.at)}</small>
            </span>
            <span className="round-detail">
              <span className="round-values">{values(r)}</span>
              {issues.length ? <Badge tone="bad">{issues.join(', ')}</Badge> : <Badge tone="ok">in range</Badge>}
            </span>
          </span>
        )
      })}
    </span>
  )
}

/**
 * One measure over time: first checks and after-correction readings as two lines, the target
 * range shaded. Tap or hover a point to see its reading.
 */
/** A round step (1, 2 or 5 times a power of ten) at least as big as raw. */
function niceStep(raw: number): number {
  const mag = 10 ** Math.floor(Math.log10(raw))
  return ([1, 2, 5, 10].find((m) => m * mag >= raw - 1e-12) ?? 10) * mag
}

export function TrendChart({
  label,
  readings,
  pick,
  min,
  max,
  digits = 1,
}: {
  label: string
  readings: KindedReading[]
  pick: (r: KindedReading) => number | undefined
  min?: number
  max?: number
  digits?: number
}) {
  const [picked, setPicked] = useState<string | null>(null)
  const pts = readings.flatMap((r) => {
    const v = pick(r)
    return v === undefined ? [] : [{ r, t: Date.parse(r.at), v }]
  })
  if (pts.length < 2) return null

  const W = 480,
    H = 220,
    L = 40,
    R = 14,
    T = 14,
    B = 26
  const vals = pts.map((p) => p.v).concat([min, max].filter((x): x is number => x !== undefined))
  let lo = Math.min(...vals),
    hi = Math.max(...vals)
  const span = hi - lo || 1
  lo -= span * 0.12
  hi += span * 0.12
  const t0 = pts[0].t,
    t1 = pts.at(-1)!.t
  const x = (t: number) => L + ((t - t0) / Math.max(t1 - t0, 1)) * (W - L - R)
  const y = (v: number) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B)
  // Side scale: about five round numbers, skipping any that would crowd a limit line's label.
  const step = niceStep((hi - lo) / 5)
  const limits = [min, max].filter((v): v is number => v !== undefined)
  const ticks: number[] = []
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) {
    if (limits.every((m) => Math.abs(y(v) - y(m)) >= 14)) ticks.push(v)
  }
  const tickDigits = Math.max(0, -Math.floor(Math.log10(step) + 1e-9))
  // Limits keep their own decimals (pH 5.5) but line up with the scale (EC 1.0, not 1).
  const num = (v: number) => v.toFixed(Math.max(tickDigits, (String(v).split('.')[1] ?? '').length))
  const out = (v: number) => (min !== undefined && v < min) || (max !== undefined && v > max)
  const day = (t: number) => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
  const sel = pts.find((p) => p.r.id === picked)
  const present = KINDS.filter((k) => pts.some((p) => p.r.kind === k))
  const latest = (k: ReadingKind) => pts.filter((p) => p.r.kind === k).at(-1)

  return (
    <figure className="chart trend">
      <figcaption>
        <strong>{label}</strong>
        <span className="legend">
          {present.map((k) => (
            <span key={k}>
              <KindMark kind={k} /> {READING_KIND_LABEL[k]}
              {latest(k) && <small> · latest {latest(k)!.v.toFixed(digits)}</small>}
            </span>
          ))}
          {min !== undefined ? (
            <span>
              <span className="band-swatch" aria-hidden="true" /> Target {min}–{max}
            </span>
          ) : (
            max !== undefined && <span>Limit {max}</span>
          )}
          {pts.some((p) => out(p.v)) && (
            <span>
              <span className="out-swatch" aria-hidden="true" /> Out of range
            </span>
          )}
        </span>
      </figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${label}: first checks and after-correction readings`}>
        {ticks.map((v) => (
          <g key={v}>
            <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} className="chart-tick" />
            <text x={L - 6} y={y(v) + 4} className="chart-axis" textAnchor="end">
              {num(v)}
            </text>
          </g>
        ))}
        {/* target range */}
        {min !== undefined && max !== undefined && (
          <>
            <rect x={L} y={y(max)} width={W - L - R} height={Math.max(y(min) - y(max), 1)} className="chart-band" />
            <line x1={L} x2={W - R} y1={y(max)} y2={y(max)} className="chart-grid" />
            <line x1={L} x2={W - R} y1={y(min)} y2={y(min)} className="chart-grid" />
            <text x={L - 6} y={y(max) + 4} className="chart-axis" textAnchor="end">
              {num(max)}
            </text>
            <text x={L - 6} y={y(min) + 4} className="chart-axis" textAnchor="end">
              {num(min)}
            </text>
          </>
        )}
        {min === undefined && max !== undefined && (
          <>
            <line x1={L} x2={W - R} y1={y(max)} y2={y(max)} className="chart-grid" />
            <text x={L - 6} y={y(max) + 4} className="chart-axis" textAnchor="end">
              {num(max)}
            </text>
          </>
        )}
        <text x={L} y={H - 7} className="chart-axis">
          {day(t0)}
        </text>
        <text x={W - R} y={H - 7} className="chart-axis" textAnchor="end">
          {day(t1)}
        </text>

        {sel && <line x1={x(sel.t)} x2={x(sel.t)} y1={T} y2={H - B} className="chart-crosshair" />}

        {KINDS.map((k) => {
          const s = pts.filter((p) => p.r.kind === k)
          return (
            <g key={k} className={`series ${k}`}>
              {s.length > 1 && <polyline points={s.map((p) => `${x(p.t)},${y(p.v)}`).join(' ')} className="chart-line" />}
              {s.map((p) => {
                const cx = x(p.t),
                  cy = y(p.v)
                return (
                  <g key={p.r.id} className={`chart-point${out(p.v) ? ' out' : ''}${p === sel ? ' picked' : ''}`}>
                    {k === 'check' ? (
                      <circle cx={cx} cy={cy} r={5} />
                    ) : (
                      <path d={`M${cx} ${cy - 6.5}L${cx + 6.5} ${cy}L${cx} ${cy + 6.5}L${cx - 6.5} ${cy}Z`} />
                    )}
                  </g>
                )
              })}
            </g>
          )
        })}

        {/* larger invisible targets for fingers and the mouse */}
        {pts.map((p) => (
          <circle
            key={`hit-${p.r.id}`}
            cx={x(p.t)}
            cy={y(p.v)}
            r={14}
            className="chart-hit"
            onMouseEnter={() => setPicked(p.r.id!)}
            onClick={() => setPicked(p.r.id!)}
          >
            <title>
              {`${READING_KIND_LABEL[p.r.kind]} · ${formatDateTime(p.r.at)} · ${label} ${p.v}${out(p.v) ? ' (out of range)' : ''}`}
            </title>
          </circle>
        ))}
      </svg>
      <p className="chart-readout" aria-live="polite">
        {sel ? (
          <>
            <KindMark kind={sel.r.kind} /> {READING_KIND_LABEL[sel.r.kind]} · {formatDateTime(sel.r.at)} ·{' '}
            <strong>
              {label} {sel.v}
            </strong>
            {out(sel.v) && <span className="bad-text"> · out of range</span>}
          </>
        ) : (
          <small>Tap a point to see the reading.</small>
        )}
      </p>
    </figure>
  )
}
