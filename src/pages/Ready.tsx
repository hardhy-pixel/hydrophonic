import { useLiveQuery } from 'dexie-react-hooks'
import { Link } from 'react-router-dom'
import { db } from '../db'
import { batchesInSystem, readyByVariety } from '../harvest'
import { useNow } from '../hooks'
import { formatDate, relativeDays, toISODate } from '../logic'
import { Badge, Empty, Section } from '../ui'
import { QuickSale } from '../QuickSale'

/** What is growing in the system and when it can be cut and sold. There is no stock. */
export function Ready() {
  const today = toISODate(useNow())
  const list = useLiveQuery(batchesInSystem, [])
  const systems = useLiveQuery(() => db.systems.toArray(), [])
  if (!list || !systems) return null

  const lines = readyByVariety(list, today)
  const readyNow = lines.reduce((s, l) => s + l.readyNow, 0)
  const thisWeek = lines.reduce((s, l) => s + l.thisWeek, 0)
  const sysName = (id?: string) => systems.find((s) => s.id === id)?.name

  return (
    <div className="page">
      <div className="section-head">
        <h1>Ready to sell</h1>
        <Link className="button primary" to="/orders/new">
          + New order
        </Link>
      </div>
      <p className="lead">
        {readyNow} plants ready to sell now, {thisWeek} more this week. Marking an order delivered cuts its
        heads from the ready batches first.
      </p>
      <QuickSale lines={lines} today={today} />

      {lines.length === 0 && (
        <Empty>
          Nothing growing in the system. Transplant a batch from <Link to="/batches">Batches</Link>.
        </Empty>
      )}

      {lines.map((line) => (
        <Section
          key={line.variety.id}
          title={line.variety.name}
          action={
            <span className="note">
              {line.readyNow} ready{line.thisWeek > 0 && ` · ${line.thisWeek} this week`}
              {line.later > 0 && ` · ${line.later} later`}
            </span>
          }
        >
          <ul className="list">
            {line.batches.map(({ batch, left, readyDate }) => {
              const ready = readyDate <= today
              return (
                <li key={batch.id}>
                  <Link className="row" to={`/batches/${batch.id}`}>
                    <span>
                      <strong>
                        {left} plants{batch.no ? ` · #${batch.no}` : ''}
                      </strong>{' '}
                      {ready ? <Badge tone="ok">Ready to sell</Badge> : <Badge tone="muted">Growing</Badge>}
                      <small>
                        {sysName(batch.systemId) ?? 'System'} ·{' '}
                        {ready
                          ? `ready since ${formatDate(readyDate)}`
                          : `ready ${relativeDays(readyDate, today)} (${formatDate(readyDate)})`}
                      </small>
                    </span>
                  </Link>
                </li>
              )
            })}
          </ul>
        </Section>
      ))}
    </div>
  )
}
