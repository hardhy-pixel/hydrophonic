import { db, nextNo, type Customer, type Order, type OrderItem, type PayMethod, type Payment } from './db'
import { syncBatchTasks } from './batchTasks'
import { batchesInSystem, harvestForOrder, unharvestOrder } from './harvest'
import { itemHeads } from './pricing'
import { addDays, todayISO } from './logic'

export const round2 = (n: number) => Math.round(n * 100) / 100

/** All prices are in Maldivian rufiyaa. */
export const CURRENCY = 'MVR'

/** A number as money without the currency, for table cells under an "(MVR)" heading. */
export function amount(n: number): string {
  return n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

/** "MVR 45.00" */
export function money(n: number): string {
  return `${CURRENCY} ${amount(n)}`
}

export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

export function weekdayOf(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(y, m - 1, d).getDay()
}

export const orderTotal = (o: Pick<Order, 'items' | 'deliveryFee'>) =>
  round2(o.items.reduce((s, i) => s + i.qty * i.price, 0) + (o.deliveryFee || 0))

export const orderHeads = (o: Pick<Order, 'items'>) => o.items.reduce((s, i) => s + itemHeads(i), 0)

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

/**
 * Marks an order delivered and cuts its heads from the system (ready batches first),
 * logging a harvest on each batch used. All or nothing: if a variety is short, nothing changes.
 */
export async function deliverOrder(order: Order, varietyName: (id: string) => string): Promise<void> {
  const touched = await db.transaction('rw', db.orders, db.harvests, db.batches, db.varieties, async () => {
    const fresh = await db.orders.get(order.id!)
    if (!fresh || !isOpen(fresh)) throw new Error('This order is no longer open.')
    const batchIds = await harvestForOrder(fresh, varietyName)
    await db.orders.update(fresh.id!, { status: 'delivered', deliveredAt: new Date().toISOString() })
    return batchIds
  })
  for (const id of touched) await syncBatchTasks(id)
}

/**
 * Undoes "Mark delivered": the order is open again (confirmed) and its heads go back into the
 * batches they were cut from. Payments stay on the customer's account.
 */
export async function undoDelivery(order: Order): Promise<void> {
  const touched = await db.transaction('rw', db.orders, db.harvests, db.batches, async () => {
    const fresh = await db.orders.get(order.id!)
    if (!fresh || fresh.status !== 'delivered') throw new Error('This order is not marked delivered.')
    const batchIds = await unharvestOrder(fresh.id!)
    await db.orders.update(fresh.id!, { status: 'confirmed', deliveredAt: undefined })
    return batchIds
  })
  for (const id of touched) await syncBatchTasks(id)
}

// ---------------- Quick sales ----------------

/**
 * Walk-in buyers share one customer record. A fixed id, so two devices that both create it end
 * up with the same record after syncing.
 */
export const WALK_IN_ID = 'walk-in'

export interface QuickSaleInput {
  items: OrderItem[]
  buyer?: string // optional name or phone, kept in the order's notes
  paid?: PayMethod // money taken now; leave out if not paid yet (or a helper sold it)
}

/**
 * Sells lettuce on the spot: one order, delivered at once (heads cut from ready batches first),
 * plus the payment when the money was taken. All or nothing: if a variety is short, nothing is saved.
 * Returns the new order.
 */
export async function quickSale(input: QuickSaleInput, varietyName: (id: string) => string): Promise<Order> {
  const items = input.items.filter((i) => i.qty > 0)
  if (items.length === 0) throw new Error('Enter how many heads you are selling.')
  const today = todayISO()
  const now = new Date().toISOString()
  const tables = [db.orders, db.harvests, db.batches, db.varieties, db.customers, ...(input.paid ? [db.payments] : [])]
  const { order, touched } = await db.transaction('rw', tables, async () => {
    if (!(await db.customers.get(WALK_IN_ID)))
      await db.customers.put({ id: WALK_IN_ID, name: 'Walk-in customers', type: 'other', archived: false })
    const order: Order = {
      no: await nextNo('orders'),
      customerId: WALK_IN_ID,
      deliveryDate: today,
      fulfilment: 'pickup',
      items,
      deliveryFee: 0,
      notes: input.buyer?.trim() ? `Quick sale · ${input.buyer.trim()}` : 'Quick sale',
      status: 'confirmed',
      quickSale: true,
      createdAt: now,
    }
    order.id = await db.orders.add(order)
    const touched = await harvestForOrder(order, varietyName)
    await db.orders.update(order.id, { status: 'delivered', deliveredAt: now })
    if (input.paid)
      await db.payments.add({
        customerId: WALK_IN_ID,
        date: today,
        amount: orderTotal(order),
        method: input.paid,
        note: `Quick sale #${order.no}`,
      })
    return { order: { ...order, status: 'delivered' as const, deliveredAt: now }, touched }
  })
  for (const id of touched) await syncBatchTasks(id)
  return order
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
  readyNow: number // plants in the system that are ready today
  coming: number // plants in batches that become ready within 7 days
  short: number // needed minus ready minus coming, if positive
}

/** Compares the next 7 days of open orders with what is ready, or about to be, in the system. */
export async function supplyCheck(today: string): Promise<SupplyLine[]> {
  const until = addDays(today, 7)
  const [orders, inSystem] = await Promise.all([
    db.orders.where('deliveryDate').belowOrEqual(until).toArray(),
    batchesInSystem(),
  ])
  const line = new Map<string, SupplyLine>()
  const get = (id: string) => {
    let l = line.get(id)
    if (!l) line.set(id, (l = { varietyId: id, needed: 0, readyNow: 0, coming: 0, short: 0 }))
    return l
  }
  for (const o of orders.filter(isOpen)) for (const i of o.items) get(i.varietyId).needed += itemHeads(i)
  if (line.size === 0) return []
  for (const b of inSystem) {
    if (!line.has(b.variety.id!)) continue
    if (b.readyDate <= today) get(b.variety.id!).readyNow += b.left
    else if (b.readyDate <= until) get(b.variety.id!).coming += b.left
  }
  for (const l of line.values()) l.short = Math.max(0, l.needed - l.readyNow - l.coming)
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
