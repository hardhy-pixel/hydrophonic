import { db, nextNo, type Customer, type Grade, type Order, type OrderItem, type Payment } from './db'
import { addDays, expectedHarvest } from './logic'
import { removeStock } from './stock'

export const round2 = (n: number) => Math.round(n * 100) / 100

export function money(n: number): string {
  return n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

export function weekdayOf(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(y, m - 1, d).getDay()
}

export const orderTotal = (o: Pick<Order, 'items' | 'deliveryFee'>) =>
  round2(o.items.reduce((s, i) => s + i.qty * i.price, 0) + (o.deliveryFee || 0))

export const orderHeads = (o: Pick<Order, 'items'>) => o.items.reduce((s, i) => s + i.qty, 0)

export const isOpen = (o: Order) => o.status === 'confirmed' || o.status === 'packed'

// ---------------- Payments ----------------

export type PayStatus = 'unpaid' | 'part' | 'paid'

export interface Account {
  owed: number // delivered total minus payments; negative = customer has credit
  paidByOrder: Map<string, number> // how much of each delivered order is covered
}

/**
 * Applies a customer's payments to their delivered orders, oldest delivery first.
 * Payments are not stored against orders, so cancelling or editing an order never
 * leaves a payment pointing at the wrong thing.
 */
export function account(orders: Order[], payments: Payment[]): Account {
  let pool = round2(payments.reduce((s, p) => s + p.amount, 0))
  const delivered = orders
    .filter((o) => o.status === 'delivered')
    .sort((a, b) => a.deliveryDate.localeCompare(b.deliveryDate) || (a.no ?? 0) - (b.no ?? 0))
  const paidByOrder = new Map<string, number>()
  let deliveredTotal = 0
  for (const o of delivered) {
    const total = orderTotal(o)
    deliveredTotal += total
    const covered = Math.min(total, pool)
    paidByOrder.set(o.id!, covered)
    pool = round2(pool - covered)
  }
  const paidTotal = payments.reduce((s, p) => s + p.amount, 0)
  return { owed: round2(deliveredTotal - paidTotal), paidByOrder }
}

export function payStatus(order: Order, acct: Account): PayStatus {
  const paid = acct.paidByOrder.get(order.id!) ?? 0
  if (paid <= 0) return 'unpaid'
  return paid + 0.005 >= orderTotal(order) ? 'paid' : 'part'
}

/** Accounts for every customer, keyed by customer id. */
export async function allAccounts(): Promise<Map<string, Account>> {
  const [orders, payments] = await Promise.all([db.orders.toArray(), db.payments.toArray()])
  const ids = new Set([...orders.map((o) => o.customerId), ...payments.map((p) => p.customerId)])
  const out = new Map<string, Account>()
  for (const id of ids) {
    out.set(
      id,
      account(
        orders.filter((o) => o.customerId === id),
        payments.filter((p) => p.customerId === id),
      ),
    )
  }
  return out
}

// ---------------- Delivery ----------------

/** Merges lines of the same variety and grade, so stock is checked once per kind. */
function combine(items: OrderItem[]): { varietyId: string; grade: Grade; qty: number }[] {
  const map = new Map<string, { varietyId: string; grade: Grade; qty: number }>()
  for (const i of items) {
    const key = `${i.varietyId}-${i.grade}`
    const cur = map.get(key) ?? { varietyId: i.varietyId, grade: i.grade, qty: 0 }
    cur.qty += i.qty
    map.set(key, cur)
  }
  return [...map.values()]
}

/**
 * Marks an order delivered and takes its heads out of stock (oldest first).
 * All or nothing: if any line is short, nothing changes and the error says which.
 */
export async function deliverOrder(order: Order, varietyName: (id: string) => string): Promise<void> {
  await db.transaction('rw', db.orders, db.stockLots, db.stockMoves, async () => {
    const fresh = await db.orders.get(order.id!)
    if (!fresh || !isOpen(fresh)) throw new Error('This order is no longer open.')
    const lines = combine(fresh.items)
    // Check every line before touching stock, so the message names exactly what is short.
    const lots = await db.stockLots.toArray()
    const short = lines.flatMap((line) => {
      const have = lots
        .filter((l) => l.varietyId === line.varietyId && l.grade === line.grade)
        .reduce((s, l) => s + l.qtyLeft, 0)
      return have < line.qty ? [`${varietyName(line.varietyId)} ${line.grade}: needs ${line.qty}, stock has ${have}`] : []
    })
    if (short.length) throw new Error(`Not enough stock. ${short.join('; ')}. Log a harvest first.`)
    for (const line of lines) {
      await removeStock(line.varietyId, line.grade, line.qty, 'sold', `Order #${fresh.no ?? ''}`)
    }
    await db.orders.update(fresh.id!, { status: 'delivered', deliveredAt: new Date().toISOString() })
  })
}

// ---------------- Standing orders ----------------

/** How many days ahead standing orders appear (PRD FR-7: 7 days). */
export const STANDING_DAYS_AHEAD = 7

/**
 * Creates this week's orders from customers' standing orders, once per customer per day.
 * Runs in one read-write transaction, so two screens calling it at once can't double up.
 * An order the owner cancelled stays cancelled: it still counts as created.
 *
 * Each standing order has a fixed id (customer + date), so two devices that both create
 * next Thursday's order end up with the same record after syncing, not two. It is saved
 * with updatedAt = 1 ("generated"), so any real change made elsewhere, like a cancellation,
 * wins over this fresh copy.
 */
export const standingOrderId = (customerId: string, date: string) => `standing-${customerId}-${date}`

export async function ensureStandingOrders(today: string): Promise<number> {
  const until = addDays(today, STANDING_DAYS_AHEAD)
  return db.transaction('rw', db.customers, db.orders, async () => {
    const customers = (await db.customers.toArray()).filter((c) => !c.archived && c.standing?.active)
    if (customers.length === 0) return 0
    let created = 0
    for (const c of customers) {
      const s = c.standing!
      for (let d = today; d <= until; d = addDays(d, 1)) {
        if (d < s.startDate || weekdayOf(d) !== s.weekday) continue
        const id = standingOrderId(c.id!, d)
        if (await db.orders.get(id)) continue
        await db.orders.add({
          id,
          no: await nextNo('orders'),
          updatedAt: 1,
          customerId: c.id!,
          deliveryDate: d,
          fulfilment: s.fulfilment,
          items: s.items.map((i) => ({ ...i })),
          deliveryFee: 0,
          status: 'confirmed',
          fromStanding: true,
          createdAt: new Date().toISOString(),
        })
        created++
      }
    }
    return created
  })
}

// ---------------- Supply check ----------------

export interface SupplyLine {
  varietyId: string
  needed: number // heads in open orders due within 7 days
  inStock: number
  coming: number // estimated heads from batches due for harvest within 7 days
  short: number // needed minus stock minus coming, if positive
}

/** Compares the next 7 days of open orders with stock and batches about to be ready. */
export async function supplyCheck(today: string): Promise<SupplyLine[]> {
  const until = addDays(today, 7)
  const [orders, lots, batches, varieties] = await Promise.all([
    db.orders.where('deliveryDate').belowOrEqual(until).toArray(),
    db.stockLots.toArray(),
    db.batches.where('stage').equals('transplanted').toArray(),
    db.varieties.toArray(),
  ])
  const line = new Map<string, SupplyLine>()
  const get = (id: string) => {
    let l = line.get(id)
    if (!l) line.set(id, (l = { varietyId: id, needed: 0, inStock: 0, coming: 0, short: 0 }))
    return l
  }
  for (const o of orders.filter(isOpen)) for (const i of o.items) get(i.varietyId).needed += i.qty
  if (line.size === 0) return []
  for (const lot of lots) if (line.has(lot.varietyId)) get(lot.varietyId).inStock += lot.qtyLeft
  for (const b of batches) {
    const v = varieties.find((x) => x.id === b.varietyId)
    if (v && line.has(v.id!) && expectedHarvest(b, v) <= until) get(v.id!).coming += b.plantSitesUsed ?? b.plants
  }
  for (const l of line.values()) l.short = Math.max(0, l.needed - l.inStock - l.coming)
  return [...line.values()]
}

// ---------------- Messages ----------------

/** WhatsApp link; digits only. Without a number WhatsApp asks which chat to use. */
export function whatsappLink(phone: string | undefined, text: string): string {
  const digits = (phone ?? '').replace(/\D/g, '')
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`
}

export function reminderText(c: Customer, owed: number): string {
  return `Hello ${c.name}, a friendly reminder that ${money(owed)} is outstanding for lettuce delivered. Thank you!`
}
