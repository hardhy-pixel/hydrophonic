import { db } from './db'
import { hourLabel } from './hooks'
import { batchesInSystem } from './harvest'
import { readingDueHour, relativeDays, reservoirStatuses, toISODate } from './logic'
import { isOpen, orderHeads } from './orders'

// What needs attention now, for the bell in the top bar. Built from the device's own data,
// so it works offline and matches the Today screen.

export type NoticeTone = 'bad' | 'warn' | 'info'

export interface Notice {
  key: string
  tone: NoticeTone
  text: string
  detail?: string
  to: string // where tapping it goes
  taskId?: string // tasks can be ticked off from the list
}

const ORDER: Record<NoticeTone, number> = { bad: 0, warn: 1, info: 2 }

export async function notifications(now: Date): Promise<Notice[]> {
  const today = toISODate(now)
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const endOfToday = startOfToday + 86_400_000
  const dueHour = await readingDueHour()
  const late = now.getHours() >= dueHour
  const [statuses, tasks, orders, customers, inSystem] = await Promise.all([
    reservoirStatuses(),
    db.tasks.orderBy('due').filter((t) => !t.doneAt && Date.parse(t.due) < endOfToday).toArray(),
    db.orders.where('deliveryDate').belowOrEqual(today).filter(isOpen).toArray(),
    db.customers.toArray(),
    batchesInSystem(),
  ])
  const out: Notice[] = []

  for (const s of statuses) {
    const to = `/reservoirs/${s.res.id}`
    if (s.issues.length) out.push({ key: `i${s.res.id}`, tone: 'bad', text: `${s.res.name}: ${s.issues.join(', ')}`, to })
    if (!s.readToday)
      out.push({
        key: `r${s.res.id}`,
        tone: late ? 'bad' : 'warn',
        text: `${s.res.name}: no reading today`,
        detail: `Due by ${hourLabel(dueHour)}`,
        to,
      })
    if (s.changeDue && s.changeDue <= today)
      out.push({ key: `c${s.res.id}`, tone: 'warn', text: `${s.res.name}: full change due ${relativeDays(s.changeDue, today)}`, to })
  }

  for (const t of tasks) {
    const overdue = Date.parse(t.due) < startOfToday
    out.push({
      key: `t${t.id}`,
      tone: overdue ? 'bad' : 'info',
      text: t.title,
      detail: overdue ? `Overdue: was due ${relativeDays(toISODate(new Date(t.due)), today)}` : 'Due today',
      to: t.batchId ? `/batches/${t.batchId}` : t.reservoirId ? `/reservoirs/${t.reservoirId}` : '/',
      taskId: t.id,
    })
  }

  for (const o of orders) {
    const c = customers.find((x) => x.id === o.customerId)?.name ?? 'Customer'
    const overdue = o.deliveryDate < today
    out.push({
      key: `o${o.id}`,
      tone: overdue ? 'bad' : 'info',
      text: `Order #${o.no ?? ''}: ${orderHeads(o)} heads for ${c}`,
      detail: overdue ? `Was due ${relativeDays(o.deliveryDate, today)}, not delivered` : `${o.fulfilment === 'pickup' ? 'Pickup' : 'Delivery'} today`,
      to: `/orders/${o.id}`,
    })
  }

  const ready = new Map<string, { name: string; plants: number }>()
  for (const b of inSystem) {
    if (b.readyDate > today) continue
    const cur = ready.get(b.variety.id!) ?? { name: b.variety.name, plants: 0 }
    cur.plants += b.left
    ready.set(b.variety.id!, cur)
  }
  for (const [id, r] of ready)
    out.push({ key: `s${id}`, tone: 'info', text: `${r.plants} × ${r.name} ready to sell`, to: '/ready' })

  return out.sort((a, b) => ORDER[a.tone] - ORDER[b.tone])
}
