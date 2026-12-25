import { useLiveQuery } from 'dexie-react-hooks'
import { Link } from 'react-router-dom'
import { db } from '../db'
import { batchesInSystem, readyByVariety } from '../harvest'
import { useNow } from '../hooks'
import { formatDate, relativeDays, toISODate } from '../logic'
import { Empty } from '../ui'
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
      {lines.length === 0 && (
        <Empty>
          Nothing growing in the system. Transplant a batch from <Link to="/batches">Batches</Link>.
        </Empty>
      )}

      <div className="ready-varieties">
        {lines.map((line) => {
          const growing = line.thisWeek + line.later
          const next = line.batches.find((x) => x.readyDate > today)
          return (
            <section key={line.variety.id} className={`variety-card${line.readyNow > 0 ? ' has-ready' : ''}`}>
              <header className="variety-head">
                <div>
                  <h2>{line.variety.name}</h2>
                  <small>
                    {growing > 0 && next
                      ? `${growing} more growing · next ready ${formatDate(next.readyDate)}`
                      : 'Nothing else growing'}
                  </small>
                </div>
                <div className="variety-avail">
                  <b>{line.readyNow}</b>
                  <small>available now</small>
                </div>
              </header>
              <ul className="batch-cards">
                {line.batches.map(({ batch, left, readyDate, planted, sold, damaged }) => {
                  const ready = readyDate <= today
                  return (
                    <li key={batch.id}>
                      <Link className={`batch-card${ready ? ' is-ready' : ''}`} to={`/batches/${batch.id}`}>
                        <div className="batch-card-head">
                          <strong>{batch.no ? `Batch #${batch.no}` : 'Batch'}</strong>
                          <small>{sysName(batch.systemId) ?? 'System'}</small>
                          <span className="batch-chip">{ready ? 'Ready to sell' : 'Growing'}</span>
                        </div>
                        <div
                          className="batch-bar"
                          role="img"
                          aria-label={`${left} remaining, ${sold} sold, ${damaged} damaged of ${planted} planted`}
                        >
                          {left > 0 && <span className="seg remaining" style={{ flexGrow: left }} />}
                          {sold > 0 && <span className="seg sold" style={{ flexGrow: sold }} />}
                          {damaged > 0 && <span className="seg damaged" style={{ flexGrow: damaged }} />}
                        </div>
                        <dl className="batch-stats">
                          <div>
                            <dt>
                              <i className="dot remaining" /> Remaining
                            </dt>
                            <dd>{left}</dd>
                          </div>
                          <div>
                            <dt>
                              <i className="dot sold" /> Sold
                            </dt>
                            <dd>{sold}</dd>
                          </div>
                          <div>
                            <dt>
                              <i className="dot damaged" /> Damaged
                            </dt>
                            <dd>{damaged}</dd>
                          </div>
                          <div>
                            <dt>Planted</dt>
                            <dd>{planted}</dd>
                          </div>
                        </dl>
                        <div className="batch-when">
                          <span>
                            {ready
                              ? `Ready since ${formatDate(readyDate)}`
                              : `Ready ${relativeDays(readyDate, today)} (${formatDate(readyDate)})`}
                          </span>
                          <span className="tank-go" aria-hidden="true">
                            ›
                          </span>
                        </div>
                      </Link>
                    </li>
                  )
                })}
              </ul>
            </section>
          )
        })}
      </div>

      <QuickSale lines={lines} today={today} />
    </div>
  )
}
