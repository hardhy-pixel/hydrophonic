import { useLiveQuery } from 'dexie-react-hooks'
import { Link } from 'react-router-dom'
import { useNow, useReadingDueHour } from '../hooks'
import { formatDateTime, relativeDays, reservoirStatuses, toISODate } from '../logic'
import { Badge, Empty } from '../ui'

export function Reservoirs() {
  const now = useNow()
  const today = toISODate(now)
  // `today` in deps re-runs the query after midnight, so "read today" resets.
  const statuses = useLiveQuery(reservoirStatuses, [today])
  const dueHour = useReadingDueHour()
  if (!statuses) return null
  const late = now.getHours() >= dueHour

  return (
    <div className="page">
      <h1>Reservoirs</h1>
      {statuses.length === 0 && (
        <Empty>
          Add a reservoir in <Link to="/setup">Setup</Link> to start logging pH and EC.
        </Empty>
      )}
      <ul className="list">
        {statuses.map(({ res, latest, issues, readToday, changeDue }) => (
          <li key={res.id}>
            <Link className="row" to={`/reservoirs/${res.id}`}>
              <span>
                <strong>{res.name}</strong>{' '}
                {issues.length > 0 ? (
                  <Badge tone="bad">out of range</Badge>
                ) : !readToday ? (
                  <Badge tone={late ? 'warn' : 'muted'}>no reading today</Badge>
                ) : (
                  <Badge tone="ok">ok</Badge>
                )}
                <small>
                  {latest
                    ? `${formatDateTime(latest.at)} · ${[
                        latest.ph !== undefined && `pH ${latest.ph}`,
                        latest.ec !== undefined && `EC ${latest.ec}`,
                        latest.tempC !== undefined && `${latest.tempC} °C`,
                      ]
                        .filter(Boolean)
                        .join(' · ')}`
                    : 'No readings yet'}
                </small>
                {issues.length > 0 && <small className="bad-text">{issues.join(', ')}</small>}
                <small>
                  {changeDue
                    ? `Full change ${changeDue <= today ? 'due ' : ''}${relativeDays(changeDue, today)}`
                    : 'No full change logged yet'}
                </small>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  )
}
