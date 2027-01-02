import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { db } from '../db'
import { useNow } from '../hooks'
import { useIsHelper } from '../sync'
import { PAY_LABEL, PAY_TONE, STATUS_LABEL } from '../labels'
import { addDays, daysBetween, formatDate, relativeDays, toISODate } from '../logic'
import { allAccounts, ensureStandingOrders, isOpen, money, orderHeads, orderTotal, payStatus, supplyCheck } from '../orders'
import { itemText } from '../pricing'
import { Badge, Empty, Section } from '../ui'

type Tab = 'upcoming' | 'unpaid' | 'past'

export function Orders() {
  const helper = useIsHelper()
  const today = toISODate(useNow())
  useEffect(() => {
    void ensureStandingOrders(today)
  }, [today])

  const orders = useLiveQuery(() => db.orders.toArray(), [])
  const customers = useLiveQuery(() => db.customers.toArray(), [])
  const varieties = useLiveQuery(() => db.varieties.toArray(), [])
  const accounts = useLiveQuery(allAccounts, [])
  const supply = useLiveQuery(() => supplyCheck(today), [today])
  const [tab, setTab] = useState<Tab>('upcoming')
  if (!orders || !customers || !varieties || !accounts || !supply) return null

  const cName = (id: string) => customers.find((c) => c.id === id)?.name ?? '?'
  const vName = (id: string) => varieties.find((v) => v.id === id)?.name ?? '?'

  const upcoming = orders.filter(isOpen).sort((a, b) => a.deliveryDate.localeCompare(b.deliveryDate))
  const unpaid = orders
    .filter((o) => o.status === 'delivered')
    .map((o) => ({ o, ps: payStatus(o, accounts.get(o.customerId)!), paid: accounts.get(o.customerId)!.paidByOrder.get(o.id!) ?? 0 }))
    .filter((x) => x.ps !== 'paid')
    .sort((a, b) => a.o.deliveryDate.localeCompare(b.o.deliveryDate))
  const pastFrom = addDays(today, -60)
  const past = orders
    .filter((o) => !isOpen(o) && o.deliveryDate >= pastFrom)
    .sort((a, b) => b.deliveryDate.localeCompare(a.deliveryDate))
  const unpaidTotal = unpaid.reduce((s, x) => s + orderTotal(x.o) - x.paid, 0)

  // Group upcoming orders by delivery day.
  const days = [...new Set(upcoming.map((o) => o.deliveryDate))]

  return (
    <div className="page">
      <div className="section-head">
        <h1>Orders</h1>
        <Link className="button primary" to="/orders/new">
          + New order
        </Link>
      </div>
      <p>
        <Link to="/customers">Customers and payments →</Link>
      </p>

      {supply.length > 0 && (
        <Section title="Next 7 days: orders vs supply">
          <ul className="list">
            {supply.map((s) => (
              <li key={s.varietyId} className={`row static ${s.short ? 'alert-bad' : ''}`}>
                <span>
                  <strong>
                    {vName(s.varietyId)}: {s.needed} heads ordered
                  </strong>
                  <small>
                    {s.readyNow} ready in the system now · {s.coming} more ready this week
                  </small>
                  {s.short > 0 && <small className="bad-text">Short by about {s.short} heads</small>}
                </span>
              </li>
            ))}
          </ul>
        </Section>
      )}

      <div className="tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'upcoming'} onClick={() => setTab('upcoming')}>
          Upcoming ({upcoming.length})
        </button>
        {!helper && (
          <button role="tab" aria-selected={tab === 'unpaid'} onClick={() => setTab('unpaid')}>
            Unpaid ({unpaid.length})
          </button>
        )}
        <button role="tab" aria-selected={tab === 'past'} onClick={() => setTab('past')}>
          Past
        </button>
      </div>

      {tab === 'upcoming' && (
        <>
          {upcoming.length === 0 && <Empty>No open orders.</Empty>}
          {days.map((day) => (
            <Section key={day} title={`${formatDate(day)} · ${relativeDays(day, today)}`}>
              <ul className="list">
                {upcoming
                  .filter((o) => o.deliveryDate === day)
                  .map((o) => (
                    <li key={o.id}>
                      <Link className={`row ${day < today ? 'alert-bad' : ''}`} to={`/orders/${o.id}`}>
                        <span>
                          <strong>
                            {cName(o.customerId)} · {orderHeads(o)} heads
                          </strong>{' '}
                          <Badge tone={o.status === 'packed' ? 'ok' : 'info'}>{STATUS_LABEL[o.status]}</Badge>
                          <small>
                            {o.items.map((i) => itemText(i, vName(i.varietyId))).join(', ')}
                          </small>
                          <small>
                            {o.fulfilment === 'pickup' ? 'Pickup' : 'Delivery'}
                            {!helper && ` · ${money(orderTotal(o))}`}
                            {o.fromStanding && ' · standing order'}
                          </small>
                        </span>
                      </Link>
                    </li>
                  ))}
              </ul>
            </Section>
          ))}
        </>
      )}

      {tab === 'unpaid' && !helper && (
        <>
          {unpaid.length === 0 ? (
            <Empty>Everything delivered is paid.</Empty>
          ) : (
            <p>
              <strong className="bad-text">{money(unpaidTotal)}</strong> outstanding
            </p>
          )}
          <ul className="list">
            {unpaid.map(({ o, ps, paid }) => {
              const age = daysBetween(o.deliveryDate, today)
              return (
                <li key={o.id}>
                  <Link className={`row ${age > 14 ? 'alert-bad' : ''}`} to={`/customers/${o.customerId}`}>
                    <span>
                      <strong>
                        {cName(o.customerId)} · {money(orderTotal(o) - paid)}
                      </strong>{' '}
                      <Badge tone={PAY_TONE[ps]}>{PAY_LABEL[ps]}</Badge>
                      <small>
                        Order #{o.no} delivered {formatDate(o.deliveryDate)} · {age} days ago
                      </small>
                    </span>
                  </Link>
                </li>
              )
            })}
          </ul>
        </>
      )}

      {tab === 'past' && (
        <>
          {past.length === 0 && <Empty>No delivered or cancelled orders in the last 60 days.</Empty>}
          <ul className="list">
            {past.map((o) => {
              const ps = o.status === 'delivered' ? payStatus(o, accounts.get(o.customerId)!) : undefined
              return (
                <li key={o.id}>
                  <Link className="row" to={`/orders/${o.id}`}>
                    <span>
                      <strong>
                        {cName(o.customerId)} · {formatDate(o.deliveryDate)}
                        {!helper && ` · ${money(orderTotal(o))}`}
                      </strong>{' '}
                      <Badge tone={o.status === 'cancelled' ? 'muted' : 'ok'}>{STATUS_LABEL[o.status]}</Badge>{' '}
                      {ps && !helper && <Badge tone={PAY_TONE[ps]}>{PAY_LABEL[ps]}</Badge>}
                    </span>
                  </Link>
                </li>
              )
            })}
          </ul>
        </>
      )}
    </div>
  )
}
