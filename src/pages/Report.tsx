import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { db } from '../db'
import { useNow } from '../hooks'
import { categoryLabel, CUSTOMER_TYPES } from '../labels'
import { toISODate } from '../logic'
import { allAccounts, amount, money } from '../orders'
import { addMonths, allTimeTotals, monthCsv, monthLabel, monthOf, monthReports, type AllTime } from '../report'
import { Empty, Section } from '../ui'

const HISTORY_MONTHS = 6

export function Report() {
  const today = toISODate(useNow())
  const [month, setMonth] = useState(monthOf(today))
  const months = Array.from({ length: HISTORY_MONTHS }, (_, i) => addMonths(month, -i))
  const loaded = useLiveQuery(async () => ({ month, reports: await monthReports(months) }), [month])
  const customers = useLiveQuery(() => db.customers.toArray(), [])
  const accounts = useLiveQuery(allAccounts, [])
  const allTime = useLiveQuery(allTimeTotals, [])
  // While a new month loads, useLiveQuery still holds the previous result: wait for the right one.
  if (!loaded || loaded.month !== month || !customers || !accounts) return null
  const reports = loaded.reports
  const r = reports.get(month)!

  const owed = [...accounts.values()].reduce((s, a) => s + Math.max(0, a.owed), 0)
  const cName = (id: string) => customers.find((c) => c.id === id)?.name ?? '?'
  const cats = Object.entries(r.expensesByCategory).sort((a, b) => b[1] - a[1]) as [
    Parameters<typeof categoryLabel>[0],
    number,
  ][]
  const maxCat = Math.max(...cats.map((c) => c[1]), 1)
  const wasteBase = r.harvested + r.rejected
  const empty = r.sales === 0 && r.expenses === 0 && r.harvested === 0 && r.received === 0

  async function download() {
    const csv = await monthCsv(month)
    const url = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }))
    const a = document.createElement('a')
    a.href = url
    a.download = `leafy-grow-${month}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="page">
      <div className="section-head">
        <h1>Report</h1>
        <Link className="button" to="/expenses">
          Expenses
        </Link>
      </div>

      {allTime && <AllTimeCard t={allTime} />}

      <div className="month-nav">
        <button aria-label="Previous month" onClick={() => setMonth(addMonths(month, -1))}>
          ‹
        </button>
        <strong>{monthLabel(month)}</strong>
        <button aria-label="Next month" onClick={() => setMonth(addMonths(month, 1))} disabled={month >= monthOf(today)}>
          ›
        </button>
      </div>

      {empty ? (
        <Empty>Nothing recorded in {monthLabel(month)}.</Empty>
      ) : (
        <>
          <div className="stats">
            <div className="stat">
              <small>Profit</small>
              <strong className={r.profit < 0 ? 'bad-text' : 'ok-text'}>{money(r.profit)}</strong>
            </div>
            <div className="stat">
              <small>Sales</small>
              <strong>{money(r.sales)}</strong>
            </div>
            <div className="stat">
              <small>Expenses</small>
              <strong>{money(r.expenses)}</strong>
            </div>
            <div className="stat">
              <small>Cash received</small>
              <strong>{money(r.received)}</strong>
            </div>
          </div>
          <p className="note">
            Sales count orders delivered this month, paid or not. Profit is sales minus expenses.
            {r.equipment > 0 &&
              ` Expenses include ${money(r.equipment)} of equipment; without it, profit would be ${money(r.profit + r.equipment)}.`}
          </p>

          <Section title="Per head">
            <dl className="facts">
              <dt>Heads sold</dt>
              <dd>
                {r.headsSold} in {r.ordersDelivered} order{r.ordersDelivered === 1 ? '' : 's'}
              </dd>
              <dt>Average price</dt>
              <dd>{r.avgPrice !== undefined ? money(r.avgPrice) : '—'}</dd>
              <dt>Cost per head sold</dt>
              <dd>{r.costPerHead !== undefined ? money(r.costPerHead) : '—'}</dd>
              {r.avgPrice !== undefined && r.costPerHead !== undefined && (
                <>
                  <dt>Margin per head</dt>
                  <dd className={r.avgPrice < r.costPerHead ? 'bad-text' : ''}>{money(r.avgPrice - r.costPerHead)}</dd>
                </>
              )}
            </dl>
          </Section>

          {r.sales > 0 && (
            <Section title="Sales by customer type">
              <dl className="facts">
                {CUSTOMER_TYPES.filter((t) => r.salesByType[t.value]).map((t) => (
                  <div key={t.value} className="contents">
                    <dt>{t.label}</dt>
                    <dd>
                      {money(r.salesByType[t.value]!)} ({Math.round((r.salesByType[t.value]! / r.sales) * 100)}%)
                    </dd>
                  </div>
                ))}
              </dl>
              {r.topCustomers.length > 0 && (
                <>
                  <h3>Top customers</h3>
                  <ol className="plain">
                    {r.topCustomers.map((c) => (
                      <li key={c.customerId}>
                        <Link to={`/customers/${c.customerId}`}>{cName(c.customerId)}</Link> · {money(c.total)}
                      </li>
                    ))}
                  </ol>
                </>
              )}
            </Section>
          )}

          <Section title="Expenses by category" action={<Link to="/expenses">Add</Link>}>
            {cats.length === 0 && <Empty>No expenses recorded this month.</Empty>}
            <ul className="bars">
              {cats.map(([cat, sum]) => (
                <li key={cat}>
                  <span>{categoryLabel(cat)}</span>
                  <span className="bar">
                    <span style={{ width: `${(sum / maxCat) * 100}%` }} />
                  </span>
                  <span className="num">{money(sum)}</span>
                </li>
              ))}
            </ul>
          </Section>

          <Section title="Production and waste">
            <dl className="facts">
              <dt>Harvested (A + B)</dt>
              <dd>{r.harvested} heads</dd>
              <dt>Rejected at harvest</dt>
              <dd>
                {r.rejected} heads{wasteBase > 0 && ` (${Math.round((r.rejected / wasteBase) * 100)}%)`}
              </dd>
              {r.spoiled > 0 && (
                <>
                  <dt>Spoiled in stock (old records)</dt>
                  <dd>{r.spoiled} heads</dd>
                </>
              )}
            </dl>
          </Section>
        </>
      )}

      <Section title="Last 6 months">
        <table className="table">
          <thead>
            <tr>
              <th>Month</th>
              <th className="num">Sales (MVR)</th>
              <th className="num">Costs (MVR)</th>
              <th className="num">Profit (MVR)</th>
            </tr>
          </thead>
          <tbody>
            {months.map((m) => {
              const x = reports.get(m)!
              return (
                <tr key={m} aria-current={m === month ? 'true' : undefined}>
                  <td>
                    <button className="link" onClick={() => setMonth(m)}>
                      {monthLabel(m, 'short')}
                    </button>
                  </td>
                  <td className="num">{amount(x.sales)}</td>
                  <td className="num">{amount(x.expenses)}</td>
                  <td className={`num ${x.profit < 0 ? 'bad-text' : ''}`}>{amount(x.profit)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </Section>

      {owed > 0 && (
        <p>
          <Link to="/orders">
            <span className="bad-text">{money(owed)}</span> still owed by customers →
          </Link>
        </p>
      )}

      <div className="buttons">
        <button onClick={download}>Download {monthLabel(month, 'short')} as CSV</button>
      </div>
    </div>
  )
}

/** Profit or loss since the first record, so the owner sees whether the farm has paid for itself. */
function AllTimeCard({ t }: { t: AllTime }) {
  if (!t.since) return null
  const loss = t.profit < 0
  return (
    <section className={`card alltime ${loss ? 'loss' : 'gain'}`}>
      <div className="alltime-head">
        <small>All time · since {monthLabel(t.since)}</small>
        <strong className={loss ? 'bad-text' : 'ok-text'}>
          {loss ? 'Loss ' : 'Profit '}
          {money(Math.abs(t.profit))}
        </strong>
      </div>
      <dl className="facts">
        <dt>Sales</dt>
        <dd>
          {money(t.sales)} ({t.headsSold} heads)
        </dd>
        <dt>Expenses</dt>
        <dd>{money(t.expenses)}</dd>
        <dt>Cash received</dt>
        <dd>{money(t.received)}</dd>
      </dl>
      {loss && t.equipment > 0 && (
        <p className="note">
          Expenses include {money(t.equipment)} of equipment, which is paid once.
          {t.profit + t.equipment >= 0
            ? ` Without it you would be ${money(t.profit + t.equipment)} in profit.`
            : ` Without it the loss would be ${money(-(t.profit + t.equipment))}.`}
        </p>
      )}
    </section>
  )
}
