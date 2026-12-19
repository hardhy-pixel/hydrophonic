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

  // Reservoir alerts
  const alerts = statuses.flatMap((s) => {
    const out: { key: string; tone: 'bad' | 'warn'; text: string; id: string }[] = []
    if (s.issues.length) out.push({ key: `i${s.res.id}`, tone: 'bad', text: `${s.res.name}: ${s.issues.join(', ')}`, id: s.res.id! })
    if (!s.readToday)
      out.push({
        key: `r${s.res.id}`,
        tone: late ? 'bad' : 'warn',
        text: `${s.res.name}: no reading today${late ? ` (due by ${hourLabel(dueHour)})` : ''}`,
        id: s.res.id!,
      })
    if (s.changeDue && s.changeDue <= today)
      out.push({ key: `c${s.res.id}`, tone: 'warn', text: `${s.res.name}: full change due ${relativeDays(s.changeDue, today)}`, id: s.res.id! })
    return out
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
        {statuses.length > 0 && alerts.length === 0 && <p className="ok-text">All reservoirs read today and in range.</p>}
        <ul className="list">
          {alerts.map((a) => (
            <li key={a.key}>
              <Link className={`row alert-${a.tone}`} to={`/reservoirs/${a.id}`}>
                <span>{a.text}</span>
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
