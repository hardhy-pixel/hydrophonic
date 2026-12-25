import { db, type Grade, type OrderItem, type Variety, type VarietyType } from './db'

// Prices for small heads and for lettuce sold by weight. When the farm hasn't set them, they are
// suggested from the normal price per head and the average head weight, so each gram of lettuce
// earns about the same whichever way it is sold.

export type SaleUnit = 'head' | 'kg'

export const GRADE_LABEL: Record<Grade, string> = { A: 'Normal', B: 'Small' }

/** Typical weight of a full-size hydroponic head, in grams. */
export const TYPICAL_HEAD_G: Record<VarietyType, number> = {
  romaine: 300,
  butterhead: 200,
  oakleaf: 200,
  lollo: 180,
  other: 220,
}

/** A small head weighs about this share of a normal one. */
export const SMALL_SHARE = 0.6

export const headWeight = (v: Pick<Variety, 'type' | 'headWeightG'>) => v.headWeightG ?? TYPICAL_HEAD_G[v.type] ?? 220

/** Rounds to a price that is easy to say and give change for. */
export function nicePrice(n: number): number {
  if (!Number.isFinite(n) || n <= 0) return 0
  const step = n < 20 ? 0.5 : n < 100 ? 1 : 5
  return Math.round(n / step) * step
}

export const suggestedSmall = (v: Variety) => nicePrice(v.pricePerHead * SMALL_SHARE)
export const suggestedKg = (v: Variety) => nicePrice((v.pricePerHead * 1000) / headWeight(v))

export const smallPrice = (v: Variety) => v.priceSmall ?? suggestedSmall(v)
export const kgPrice = (v: Variety) => v.pricePerKg ?? suggestedKg(v)

/** The price to start an order line at. */
export function unitPrice(v: Variety, grade: Grade, unit: SaleUnit): number {
  if (unit === 'kg') return kgPrice(v)
  return grade === 'B' ? smallPrice(v) : v.pricePerHead
}

/** About how many heads make up `kg` of this variety and size (at least 1). */
export function headsForKg(v: Variety, grade: Grade, kg: number): number {
  const g = headWeight(v) * (grade === 'B' ? SMALL_SHARE : 1)
  return Math.max(1, Math.round((kg * 1000) / g))
}

/** Heads an order line takes from the system. */
export const itemHeads = (i: OrderItem) => (i.unit === 'kg' ? (i.heads ?? 0) : i.qty)

/** "12 × Romaine", "1.5 kg Romaine (small)". */
export function itemText(i: OrderItem, name: string): string {
  const qty = i.unit === 'kg' ? `${i.qty} kg` : `${i.qty} ×`
  return `${qty} ${name}${i.grade === 'B' ? ' (small)' : ''}`
}

/**
 * What a head has cost so far: all expenses divided by all heads cut. Undefined until both exist.
 * A rough floor for prices, not an exact cost per variety.
 */
export async function costPerHead(): Promise<number | undefined> {
  const [expenses, harvests] = await Promise.all([db.expenses.toArray(), db.harvests.toArray()])
  const spent = expenses.reduce((s, e) => s + e.amount, 0)
  const heads = harvests.reduce((s, h) => s + h.gradeA + h.gradeB + h.rejected, 0)
  return spent > 0 && heads > 0 ? spent / heads : undefined
}

/** What an order holds, for a summary: "6 heads", "1.5 kg (about 8 heads)", "4 heads + 1 kg". */
export function orderQtyText(items: OrderItem[]): string {
  const heads = items.filter((i) => i.unit !== 'kg').reduce((s, i) => s + i.qty, 0)
  const kg = Math.round(items.filter((i) => i.unit === 'kg').reduce((s, i) => s + i.qty, 0) * 100) / 100
  const kgHeads = items.filter((i) => i.unit === 'kg').reduce((s, i) => s + (i.heads ?? 0), 0)
  const h = `${heads} head${heads === 1 ? '' : 's'}`
  if (!kg) return h
  return heads ? `${h} + ${kg} kg` : `${kg} kg (about ${kgHeads} heads)`
}
