import type { Grade, OrderItem, Variety } from './db'
import { parseNum } from './logic'
import { headsForKg, unitPrice, type SaleUnit } from './pricing'

/** An order line while it is being typed: numbers stay as text until saved. */
export interface ItemDraft {
  varietyId: string
  grade: Grade
  unit: SaleUnit
  qty: string
  price: string
}

export const toDrafts = (items: OrderItem[]): ItemDraft[] =>
  items.map((i) => ({
    varietyId: i.varietyId,
    grade: i.grade,
    unit: i.unit ?? 'head',
    qty: String(i.qty),
    price: String(i.price),
  }))

/** The starting price of a line, as text (empty when the variety has no price). */
export function draftPrice(v: Variety | undefined, grade: Grade, unit: SaleUnit): string {
  const p = v ? unitPrice(v, grade, unit) : 0
  return p ? String(p) : ''
}

export function newDraft(varieties: Variety[]): ItemDraft {
  const v = varieties[0]
  return { varietyId: v.id!, grade: 'A', unit: 'head', qty: '', price: draftPrice(v, 'A', 'head') }
}

/** Converts drafts to order lines, or returns an error message. Empty rows are skipped. */
export function fromDrafts(drafts: ItemDraft[], varieties: Variety[]): OrderItem[] | string {
  const items: OrderItem[] = []
  for (const d of drafts) {
    if (d.qty.trim() === '' && d.price.trim() === '') continue
    const qty = parseNum(d.qty)
    const price = d.price.trim() === '' ? 0 : parseNum(d.price)
    if (d.unit === 'kg') {
      if (qty === undefined || qty <= 0) return 'Each kg line needs a weight, e.g. 1.5'
    } else if (qty === undefined || qty <= 0 || !Number.isInteger(qty)) return 'Each line needs a whole number of heads.'
    if (price === undefined || price < 0) return 'Prices must be numbers, e.g. 2.50'
    if (d.unit === 'kg') {
      const v = varieties.find((x) => x.id === d.varietyId)
      const kg = Math.round(qty * 100) / 100
      items.push({ varietyId: d.varietyId, grade: d.grade, unit: 'kg', qty: kg, price, heads: v ? headsForKg(v, d.grade, kg) : Math.ceil(kg * 4) })
    } else items.push({ varietyId: d.varietyId, grade: d.grade, qty, price })
  }
  return items.length ? items : 'Add at least one line.'
}
