import { Link } from 'react-router-dom'
import { hourLabel } from './hooks'
import { formatDateTime, maxWaterTemp, READING_KIND_LABEL, relativeDays, type ReservoirStatus } from './logic'

type Metric = { label: string; value?: number; unit?: string; target: string; off?: string }

const time = (at: string) => new Date(at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })

/**
 * One tank as a card: a status pill, a tile per value (pH, EC, water) with its target, and when it was read.
 * Only the value that is off turns red. `full` adds today's check/correction times and the full-change schedule.
 */
export function TankCard({
  status: s,
  today,
  dueHour,
  late,
  full = false,
}: {
  status: ReservoirStatus
  today: string
  dueHour: number
  late: boolean
  full?: boolean
}) {
  const { res, latest: r } = s
  const maxT = maxWaterTemp(res)
  const metrics: Metric[] = [
    {
      label: 'pH',
      value: r?.ph,
      target: `${res.phMin}–${res.phMax}`,
      off: r?.ph === undefined ? undefined : r.ph < res.phMin ? 'Low' : r.ph > res.phMax ? 'High' : undefined,
    },
    {
      label: 'EC',
      value: r?.ec,
      target: `${res.ecMin}–${res.ecMax}`,
      off: r?.ec === undefined ? undefined : r.ec < res.ecMin ? 'Low' : r.ec > res.ecMax ? 'High' : undefined,
    },
    {
      label: 'Water',
      value: r?.tempC,
      unit: '°C',
      target: `≤ ${maxT}`,
      off: r?.tempC !== undefined && r.tempC > maxT ? 'Too warm' : undefined,
    },
  ]
  const tone = !s.readToday ? (late ? 'bad' : 'warn') : s.issues.length ? 'bad' : 'ok'
  const pill = !s.readToday
    ? late
      ? 'Reading overdue'
      : `Read by ${hourLabel(dueHour)}`
    : s.issues.length
      ? `${s.issues.length} out of range`
      : 'All in range'

  const when = !r
    ? 'No readings yet'
    : !s.readToday
      ? `Last read ${formatDateTime(r.at)}`
      : full && (s.firstToday || s.correctedToday)
        ? [s.firstToday, s.correctedToday]
            .filter((x) => x !== undefined)
            .map((x) => `${READING_KIND_LABEL[x.kind]} ${time(x.at)}`)
            .join(' · ')
        : `Read today at ${time(r.at)}`
  const changeIsDue = s.changeDue !== undefined && s.changeDue <= today
  const change = changeIsDue
    ? `Full change due ${relativeDays(s.changeDue!, today)}`
    : full
      ? s.changeDue
        ? `Full change ${relativeDays(s.changeDue, today)}`
        : 'No full change logged yet'
      : undefined

  return (
    <Link className={`tank-card tone-${tone}`} to={`/reservoirs/${res.id}`}>
      <div className="tank-card-head">
        <span className="tank-name">
          <strong>{res.name}</strong>
          {full && res.volumeL > 0 && <small>{res.volumeL} L</small>}
        </span>
        <span className="tank-pill">
          <span aria-hidden="true">{tone === 'ok' ? '✓' : '!'}</span> {pill}
        </span>
      </div>
      {r && (
        <div className={`tank-metrics${s.readToday ? '' : ' stale'}`}>
          {metrics.map((m) => (
            <div key={m.label} className={`tank-metric${m.off && s.readToday ? ' off' : ''}`}>
              <small>{m.label}</small>
              <b>
                {m.value ?? '—'}
                {m.value !== undefined && m.unit && <span className="unit"> {m.unit}</span>}
              </b>
              <small>{m.off ? `${m.off} · ${m.target}` : m.target}</small>
            </div>
          ))}
        </div>
      )}
      <div className="tank-card-foot">
        <span>{when}</span>
        {change && <span className={changeIsDue ? 'tank-change' : undefined}>{change}</span>}
        <span className="tank-go" aria-hidden="true">
          ›
        </span>
      </div>
    </Link>
  )
}
