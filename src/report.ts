import { db, type CustomerType, type ExpenseCategory } from './db'
import { toISODate } from './logic'
import { orderHeads, orderTotal, round2 } from './orders'
import { itemText } from './pricing'

/** 'YYYY-MM' of a YYYY-MM-DD date. */
export const monthOf = (isoDate: string) => isoDate.slice(0, 7)

/** 'YYYY-MM' shifted by n months. */
export function addMonths(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number)
  const d = new Date(y, m - 1 + n, 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

export function monthLabel(month: string, style: 'long' | 'short' = 'long'): string {
  const [y, m] = month.split('-').map(Number)
  return new Date(y, m - 1, 1).toLocaleDateString(undefined, { month: style, year: 'numeric' })
}

export interface MonthReport {
  month: string
  // Sales: orders delivered in the month (counted when delivered, paid or not).
  sales: number
  deliveryFees: number
  headsSold: number
  ordersDelivered: number
  salesByType: Partial<Record<CustomerType, number>>
  topCustomers: { customerId: string; total: number }[]
  received: number // payments received in the month
  expenses: number
  expensesByCategory: Partial<Record<ExpenseCategory, number>>
  equipment: number // part of expenses; one-off purchases make a month look worse
  profit: number // sales minus expenses
  avgPrice?: number // per head, excluding delivery fees
  costPerHead?: number // expenses / heads sold
  harvested: number // A + B heads
  rejected: number // heads rejected at harvest
  spoiled: number // heads discarded from stock
}

/** Builds reports for several months in one pass over the data. */
export async function monthReports(months: string[]): Promise<Map<string, MonthReport>> {
  const [orders, payments, expenses, harvests, moves] = await Promise.all([
    db.orders.where('status').equals('delivered').toArray(),
    db.payments.toArray(),
    db.expenses.toArray(),
    db.harvests.toArray(),
    db.stockMoves.toArray(),
  ])
  const customers = await db.customers.toArray()
  const typeOf = new Map(customers.map((c) => [c.id!, c.type]))

  const out = new Map<string, MonthReport>()
  for (const month of months) {
    const r: MonthReport = {
      month,
      sales: 0,
      deliveryFees: 0,
      headsSold: 0,
      ordersDelivered: 0,
      salesByType: {},
      topCustomers: [],
      received: 0,
      expenses: 0,
      expensesByCategory: {},
      equipment: 0,
      profit: 0,
      harvested: 0,
      rejected: 0,
      spoiled: 0,
    }
    const byCustomer = new Map<string, number>()
    for (const o of orders) {
      if (monthOf(o.deliveryDate) !== month) continue
      const total = orderTotal(o)
      r.sales += total
      r.deliveryFees += o.deliveryFee || 0
      r.headsSold += orderHeads(o)
      r.ordersDelivered++
      const t = typeOf.get(o.customerId) ?? 'other'
      r.salesByType[t] = (r.salesByType[t] ?? 0) + total
      byCustomer.set(o.customerId, (byCustomer.get(o.customerId) ?? 0) + total)
    }
    r.topCustomers = [...byCustomer.entries()]
      .map(([customerId, total]) => ({ customerId, total: round2(total) }))
      .sort((a, b) => b.total - a.total)
      .slice(0, 5)
    for (const p of payments) if (monthOf(p.date) === month) r.received += p.amount
    for (const e of expenses) {
      if (monthOf(e.date) !== month) continue
      r.expenses += e.amount
      r.expensesByCategory[e.category] = (r.expensesByCategory[e.category] ?? 0) + e.amount
      if (e.category === 'equipment') r.equipment += e.amount
    }
    for (const h of harvests) {
      if (monthOf(h.date) !== month) continue
      r.harvested += h.gradeA + h.gradeB
      r.rejected += h.rejected
    }
    // Stock moves store a full timestamp; use the local date.
    for (const m of moves) if (m.reason === 'spoiled' && monthOf(toISODate(new Date(m.date))) === month) r.spoiled += m.qty

    r.sales = round2(r.sales)
    r.received = round2(r.received)
    r.expenses = round2(r.expenses)
    r.profit = round2(r.sales - r.expenses)
    if (r.headsSold > 0) {
      r.avgPrice = round2((r.sales - r.deliveryFees) / r.headsSold)
      r.costPerHead = round2(r.expenses / r.headsSold)
    }
    out.set(month, r)
  }
  return out
}

export interface AllTime {
  since?: string // first month with any sale, payment or expense
  sales: number
  expenses: number
  equipment: number
  received: number
  profit: number // negative = loss
  headsSold: number
}

/** Totals since the farm started recording: sales, expenses and profit or loss. */
export async function allTimeTotals(): Promise<AllTime> {
  const [orders, payments, expenses] = await Promise.all([
    db.orders.where('status').equals('delivered').toArray(),
    db.payments.toArray(),
    db.expenses.toArray(),
  ])
  const r: AllTime = { sales: 0, expenses: 0, equipment: 0, received: 0, profit: 0, headsSold: 0 }
  const dates: string[] = []
  for (const o of orders) {
    r.sales += orderTotal(o)
    r.headsSold += orderHeads(o)
    dates.push(o.deliveryDate)
  }
  for (const p of payments) {
    r.received += p.amount
    dates.push(p.date)
  }
  for (const e of expenses) {
    r.expenses += e.amount
    if (e.category === 'equipment') r.equipment += e.amount
    dates.push(e.date)
  }
  r.sales = round2(r.sales)
  r.expenses = round2(r.expenses)
  r.equipment = round2(r.equipment)
  r.received = round2(r.received)
  r.profit = round2(r.sales - r.expenses)
  if (dates.length) r.since = monthOf(dates.sort()[0])
  return r
}

/** CSV for one month: delivered orders, payments and expenses, ready for a spreadsheet. */
export async function monthCsv(month: string): Promise<string> {
  const [orders, payments, expenses, customers, varieties] = await Promise.all([
    db.orders.where('status').equals('delivered').toArray(),
    db.payments.toArray(),
    db.expenses.toArray(),
    db.customers.toArray(),
    db.varieties.toArray(),
  ])
  const cName = (id: string) => customers.find((c) => c.id === id)?.name ?? ''
  const vName = (id: string) => varieties.find((v) => v.id === id)?.name ?? ''
  const cell = (v: string | number) => {
    const s = String(v)
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  const rows: (string | number)[][] = [['type', 'date', 'who / category', 'detail', 'heads', 'amount (MVR)']]
  for (const o of orders.filter((o) => monthOf(o.deliveryDate) === month)) {
    const detail = o.items.map((i) => `${itemText(i, vName(i.varietyId))} @ ${i.price}${i.unit === 'kg' ? '/kg' : ''}`).join('; ')
    rows.push(['sale', o.deliveryDate, cName(o.customerId), `#${o.no ?? ''} ${detail}`, orderHeads(o), orderTotal(o)])
  }
  for (const p of payments.filter((p) => monthOf(p.date) === month))
    rows.push(['payment', p.date, cName(p.customerId), `${p.method}${p.note ? ` ${p.note}` : ''}`, '', p.amount])
  for (const e of expenses.filter((e) => monthOf(e.date) === month))
    rows.push(['expense', e.date, e.category, e.note ?? '', '', -e.amount])
  return rows.map((r) => r.map(cell).join(',')).join('\r\n')
}
