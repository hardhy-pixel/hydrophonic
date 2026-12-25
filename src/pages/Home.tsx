import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { db, type Task } from '../db'
import {
  addDays,
  expectedHarvest,
  expectedTransplant,
  formatDate,
  formatDateTime,
  isClosed,
  maxWaterTemp,
  relativeDays,
  reservoirStatuses,
  todayISO,
  toISODate,
} from '../logic'
import { hourLabel, useNow, useReadingDueHour } from '../hooks'
import { Logo } from '../Logo'
import { SyncLine } from '../SyncLine'
import { SendTasksPanel } from '../TeamWhatsApp'
import { useIsHelper, useSyncState } from '../sync'
import { allAccounts, ensureStandingOrders, isOpen, money, orderHeads } from '../orders'
import { batchesInSystem, readyByVariety } from '../harvest'
import { Badge, Empty, ErrorText, Section } from '../ui'

type TankMetric = { label: string; value?: number; unit?: string; target: string; off?: string }

export function Home() {
  const helper = useIsHelper()
  const farmName = useSyncState().link?.farmName
  const now = useNow()
  const [sending, setSending] = useState(false)
  const today = toISODate(now)
  // `today` in deps re-runs the query after midnight, so "read today" resets.
  const statuses = useLiveQuery(reservoirStatuses, [today])
  const tasks = useLiveQuery(() => db.tasks.orderBy('due').filter((t) => !t.doneAt).toArray(), [])
  const batches = useLiveQuery(() => db.batches.toArray(), [])
  const varieties = useLiveQuery(() => db.varieties.toArray(), [])
  const inSystem = useLiveQuery(batchesInSystem, [])
  useEffect(() => {
    void ensureStandingOrders(today)
  }, [today])
  const tomorrow = addDays(today, 1)
  const soonOrders = useLiveQuery(
    () => db.orders.where('deliveryDate').belowOrEqual(tomorrow).filter(isOpen).sortBy('deliveryDate'),
    [tomorrow],
  )
  const customers = useLiveQuery(() => db.customers.toArray(), [])
  const accounts = useLiveQuery(allAccounts, [])
  const dueHour = useReadingDueHour()
  if (!statuses || !tasks || !batches || !varieties || !inSystem || !soonOrders || !customers || !accounts) return null

  const owedTotal = [...accounts.values()].reduce((s, a) => s + Math.max(0, a.owed), 0)
  const cName = (id: string) => customers.find((c) => c.id === id)?.name ?? '?'

  const weekAhead = addDays(today, 7)
  // Batch schedules add tasks weeks ahead; Today lists the next 7 days (and anything overdue).
  const weekEnd = new Date(`${addDays(today, 8)}T00:00:00`).getTime()
  const weekTasks = tasks.filter((t) => Date.parse(t.due) < weekEnd)
  const laterTasks = tasks.length - weekTasks.length
  const late = now.getHours() >= dueHour
  const variety = new Map(varieties.map((v) => [v.id!, v]))

  // One card per tank: green when today's reading is in range, red when it isn't (or is late).
  const tankLines = statuses.map((s) => {
    const r = s.latest
    const res = s.res
    const maxT = maxWaterTemp(res)
    const metrics: TankMetric[] = [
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
    const tone: 'ok' | 'bad' | 'warn' = !s.readToday ? (late ? 'bad' : 'warn') : s.issues.length ? 'bad' : 'ok'
    const pill = !s.readToday
      ? late
        ? 'Reading overdue'
        : `Read by ${hourLabel(dueHour)}`
      : s.issues.length
        ? s.issues.length === 1
          ? '1 out of range'
          : `${s.issues.length} out of range`
        : 'All in range'
    const when = r
      ? s.readToday
        ? `Read today at ${new Date(r.at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}`
        : `Last read ${formatDateTime(r.at)}`
      : 'No readings yet'
    const change = s.changeDue && s.changeDue <= today ? `Full change due ${relativeDays(s.changeDue, today)}` : undefined
    return { res, tone, pill, metrics: r ? metrics : [], stale: !s.readToday, when, change }
  })

  // Batch milestones in the next 7 days
  const coming = batches
    .filter((b) => !isClosed(b))
    .flatMap((b) => {
      const v = variety.get(b.varietyId)
      if (!v) return []
      if (b.stage === 'sown') {
        const d = expectedTransplant(b, v)
        return d <= weekAhead ? [{ b, v, what: 'Transplant', date: d }] : []
      }
      if (b.stage === 'transplanted') {
        const d = expectedHarvest(b, v)
        return d <= weekAhead ? [{ b, v, what: 'Ready to sell', date: d }] : []
      }
      return [{ b, v, what: 'Selling now', date: today }]
    })
    .sort((x, y) => x.date.localeCompare(y.date))

  const setupNeeded = varieties.length === 0 || statuses.length === 0

  const hour = now.getHours()
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'
  const tanksOk = statuses.filter((s) => s.readToday && s.issues.length === 0).length
  const ready = readyByVariety(inSystem, today)
  const readyNow = ready.reduce((sum, l) => sum + l.readyNow, 0)

  return (
    <div className="page home">
      <header className="hero" style={{ backgroundImage: `url(${import.meta.env.BASE_URL}hero.jpg)` }}>
        <nav className="hero-links" aria-label="More">
          {!helper && <Link to="/report">Report</Link>}
          {!helper && <Link to="/expenses">+ Expense</Link>}
          <Link to="/gallery">Gallery</Link>
          <Link to="/setup">Setup</Link>
        </nav>
        <div className="hero-text">
          <span className="eyebrow">{greeting}</span>
          <h1 aria-label={farmName ?? 'Leafy Grow'}>
            <Logo onPhoto />
          </h1>
          <p>{now.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
        </div>
      </header>

      <div className="glance">
        <Link to="/reservoirs" className={statuses.length && tanksOk < statuses.length ? 'warn' : ''}>
          <strong>
            {tanksOk}/{statuses.length}
          </strong>
          <small>tanks OK</small>
        </Link>
        <Link to="/orders">
          <strong>{soonOrders.length}</strong>
          <small>orders due</small>
        </Link>
        <button type="button" onClick={() => document.getElementById('tasks')?.scrollIntoView({ behavior: 'smooth' })}>
          <strong>{weekTasks.length}</strong>
          <small>tasks this week</small>
        </button>
        <Link to="/ready">
          <strong>{readyNow}</strong>
          <small>ready to sell</small>
        </Link>
      </div>
      <SyncLine />

      {setupNeeded && (
        <div className="card callout">
          <strong>Welcome to Leafy Grow.</strong> Start in <Link to="/setup">Setup</Link>: add your varieties, reservoirs
          and growing systems.
        </div>
      )}

      <div className="home-grid">
      <Section title="Nutrient solution">
        {statuses.length === 0 && <Empty>No reservoirs yet.</Empty>}
        <ul className="tank-cards">
          {tankLines.map((t) => (
            <li key={t.res.id}>
              <Link className={`tank-card tone-${t.tone}`} to={`/reservoirs/${t.res.id}`}>
                <div className="tank-card-head">
                  <strong>{t.res.name}</strong>
                  <span className="tank-pill">
                    <span aria-hidden="true">{t.tone === 'ok' ? '✓' : '!'}</span> {t.pill}
                  </span>
                </div>
                {t.metrics.length > 0 && (
                  <div className={`tank-metrics${t.stale ? ' stale' : ''}`}>
                    {t.metrics.map((m) => (
                      <div key={m.label} className={`tank-metric${m.off && !t.stale ? ' off' : ''}`}>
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
                  <span>{t.when}</span>
                  {t.change && <span className="tank-change">{t.change}</span>}
                  <span className="tank-go" aria-hidden="true">›</span>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      </Section>

      <Section title="Orders today and tomorrow" action={<Link to="/orders">All orders</Link>}>
        {soonOrders.length === 0 && <Empty>No open orders for today or tomorrow.</Empty>}
        <ul className="list">
          {soonOrders.map((o) => (
            <li key={o.id}>
              <Link className={`row ${o.deliveryDate < today ? 'alert-bad' : ''}`} to={`/orders/${o.id}`}>
                <span>
                  <strong>
                    {cName(o.customerId)} · {orderHeads(o)} heads
                  </strong>
                  <small>
                    {o.deliveryDate < today ? 'Overdue' : relativeDays(o.deliveryDate, today)} ·{' '}
                    {o.fulfilment === 'pickup' ? 'pickup' : 'delivery'} · {o.status}
                  </small>
                </span>
              </Link>
            </li>
          ))}
        </ul>
        {!helper && owedTotal > 0 && (
          <p>
            <Link to="/orders">
              <span className="bad-text">{money(owedTotal)} unpaid</span> across customers →
            </Link>
          </p>
        )}
      </Section>

      <div id="tasks">
        <Section
          title="Tasks this week"
          action={
            !helper && (
              <button className="link" onClick={() => setSending((s) => !s)}>
                WhatsApp helpers
              </button>
            )
          }
        >
          {sending && <SendTasksPanel onClose={() => setSending(false)} />}
          <TaskForm />
          {weekTasks.length === 0 && <Empty>No tasks due this week.</Empty>}
          <ul className="list">
            {weekTasks.map((t) => (
              <TaskRow key={t.id} task={t} now={now} />
            ))}
          </ul>
          {laterTasks > 0 && (
            <p className="note">
              {laterTasks} more later (see each batch's schedule in <Link to="/batches">Batches</Link>)
            </p>
          )}
        </Section>
      </div>

      <Section title="Ready to sell" action={<Link to="/ready">Open</Link>}>
        {ready.length === 0 ? (
          <Empty>Nothing growing in the system.</Empty>
        ) : (
          <ul className="list">
            {ready.map((l) => (
              <li key={l.variety.id}>
                <Link className="row" to="/ready">
                  <span>
                    <strong>
                      {l.readyNow} × {l.variety.name} ready
                    </strong>
                    <small>
                      {l.thisWeek} more this week{l.later > 0 && ` · ${l.later} later`}
                    </small>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="Coming up this week">
        {coming.length === 0 && <Empty>Nothing to transplant or ready to sell in the next 7 days.</Empty>}
        <ul className="list">
          {coming.map(({ b, v, what, date }) => (
            <li key={`${b.id}-${what}`}>
              <Link className="row" to={`/batches/${b.id}`}>
                <span>
                  <strong>
                    {what}: #{b.no} {v.name}
                  </strong>{' '}
                  {date < today && <Badge tone="bad">overdue</Badge>}
                  <small>
                    {formatDate(date)} ({relativeDays(date, today)}) · {b.plants} plants
                  </small>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </Section>
      </div>
    </div>
  )
}

function TaskRow({ task, now }: { task: Task; now: Date }) {
  const overdue = Date.parse(task.due) < now.getTime()
  return (
    <li className={`row static task ${overdue ? 'alert-bad' : ''}`}>
      <input
        type="checkbox"
        aria-label={`Done: ${task.title}`}
        onChange={() => db.tasks.update(task.id!, { doneAt: new Date().toISOString() })}
      />
      <span>
        {task.title}
        <small>
          {overdue ? 'Overdue · ' : 'Due '}
          {formatDateTime(task.due)}
        </small>
      </span>
      {task.batchId && (
        <Link className="push-right" to={`/batches/${task.batchId}`}>
          Batch
        </Link>
      )}
    </li>
  )
}

function TaskForm() {
  const [title, setTitle] = useState('')
  const [date, setDate] = useState(todayISO())
  const [error, setError] = useState('')
  async function save(e: FormEvent) {
    e.preventDefault()
    if (!title.trim()) return setError('Write the task.')
    const [y, m, d] = date.split('-').map(Number)
    await db.tasks.add({ title: title.trim(), due: new Date(y, m - 1, d, 18).toISOString() })
    setTitle('')
    setError('')
  }
  return (
    <form className="inline-form" onSubmit={save}>
      <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="New task" aria-label="New task" />
      <input type="date" value={date} onChange={(e) => setDate(e.target.value)} aria-label="Due date" />
      <button type="submit">Add</button>
      <ErrorText>{error}</ErrorText>
    </form>
  )
}
