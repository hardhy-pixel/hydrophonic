import { useLiveQuery } from 'dexie-react-hooks'
import { Link } from 'react-router-dom'
import { useNow, useReadingDueHour } from '../hooks'
import { reservoirStatuses, toISODate } from '../logic'
import { TankCard } from '../TankCard'
import { Empty } from '../ui'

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
      <h1>Tanks</h1>
      {statuses.length === 0 && (
        <Empty>
          Add a reservoir in <Link to="/setup">Setup</Link> to start logging pH and EC.
        </Empty>
      )}
      <ul className="tank-cards">
        {statuses.map((st) => (
          <li key={st.res.id}>
            <TankCard status={st} today={today} dueHour={dueHour} late={late} full />
          </li>
        ))}
      </ul>
    </div>
  )
}
