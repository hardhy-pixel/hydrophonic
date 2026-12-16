import type { Grade, OrderItem, Variety } from './db'
import { parseNum } from './logic'

/** An order line while it is being typed: numbers stay as text until saved. */
export interface ItemDraft {
  varietyId: string
  grade: Grade
  qty: string
  price: string
}

export const toDrafts = (items: OrderItem[]): ItemDraft[] =>
  items.map((i) => ({ varietyId: i.varietyId, grade: i.grade, qty: String(i.qty), price: String(i.price) }))

export function newDraft(varieties: Variety[]): ItemDraft {
  const v = varieties[0]
  return { varietyId: v.id!, grade: 'A', qty: '', price: v.pricePerHead ? String(v.pricePerHead) : '' }
}

/** Converts drafts to order lines, or returns an error message. Empty rows are skipped. */
export function fromDrafts(drafts: ItemDraft[]): OrderItem[] | string {
  const items: OrderItem[] = []
  for (const d of drafts) {
    if (d.qty.trim() === '' && d.price.trim() === '') continue
    const qty = parseNum(d.qty)
    const price = d.price.trim() === '' ? 0 : parseNum(d.price)
    if (qty === undefined || qty <= 0 || !Number.isInteger(qty)) return 'Each line needs a whole number of heads.'
    if (price === undefined || price < 0) return 'Prices must be numbers, e.g. 2.50'
    items.push({ varietyId: d.varietyId, grade: d.grade, qty, price })
  }
  return items.length ? items : 'Add at least one line.'
}
