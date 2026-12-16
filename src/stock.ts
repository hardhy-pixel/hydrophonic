import { db, type Batch, type Grade, type Harvest, type StockLot, type StockOutReason } from './db'
import { syncBatchTasks } from './batchTasks'
import { daysBetween } from './logic'

/** Heads older than this many days since harvest are flagged (PRD FR-5 default). */
export const SHELF_LIFE_DAYS = 5

export interface HarvestInput {
  date: string
  gradeA: number
  gradeB: number
  rejected: number
  rejectReason?: string
  finish: boolean // last cut: close the batch and free its plant sites
}

/** Records a harvest, puts grade A and B heads into stock, and moves the batch on. */
export async function logHarvest(batch: Batch, input: HarvestInput): Promise<void> {
  await db.transaction('rw', db.harvests, db.stockLots, db.batches, async () => {
    const harvestId = await db.harvests.add({
      batchId: batch.id!,
      date: input.date,
      gradeA: input.gradeA,
      gradeB: input.gradeB,
      rejected: input.rejected,
      rejectReason: input.rejected > 0 ? input.rejectReason : undefined,
    })
    const lots: [Grade, number][] = [
      ['A', input.gradeA],
      ['B', input.gradeB],
    ]
    for (const [grade, qty] of lots) {
      if (qty > 0) {
        await db.stockLots.add({
          varietyId: batch.varietyId,
          grade,
          harvestId: harvestId!,
          harvestDate: input.date,
          qtyIn: qty,
          qtyLeft: qty,
        })
      }
    }
    await db.batches.update(batch.id!, { stage: input.finish ? 'finished' : 'harvesting' })
  })
  await syncBatchTasks(batch.id!)
}

/**
 * Removes a mistaken harvest, only if none of its heads have left stock yet.
 * Returns false if some were already sold or discarded.
 */
export async function undoHarvest(harvest: Harvest): Promise<boolean> {
  const ok = await db.transaction('rw', db.harvests, db.stockLots, db.batches, async () => {
    const lots = await db.stockLots.where('harvestId').equals(harvest.id!).toArray()
    if (lots.some((l) => l.qtyLeft !== l.qtyIn)) return false
    await db.stockLots.bulkDelete(lots.map((l) => l.id!))
    await db.harvests.delete(harvest.id!)
    const remaining = await db.harvests.where('batchId').equals(harvest.batchId).count()
    const batch = await db.batches.get(harvest.batchId)
    if (batch && remaining === 0 && (batch.stage === 'harvesting' || batch.stage === 'finished')) {
      await db.batches.update(batch.id!, { stage: 'transplanted' })
    } else if (batch && batch.stage === 'finished') {
      await db.batches.update(batch.id!, { stage: 'harvesting' })
    }
    return true
  })
  if (ok) await syncBatchTasks(harvest.batchId)
  return ok
}

async function openLots(varietyId: string, grade: Grade): Promise<StockLot[]> {
  const lots = await db.stockLots.where('varietyId').equals(varietyId).toArray()
  return lots
    .filter((l) => l.grade === grade && l.qtyLeft > 0)
    .sort((a, b) => a.harvestDate.localeCompare(b.harvestDate) || a.id!.localeCompare(b.id!))
}

/** Takes heads out of stock, oldest harvest first. Throws if there aren't enough. */
export async function removeStock(
  varietyId: string,
  grade: Grade,
  qty: number,
  reason: StockOutReason,
  note?: string,
): Promise<void> {
  await db.transaction('rw', db.stockLots, db.stockMoves, async () => {
    const lots = await openLots(varietyId, grade)
    const available = lots.reduce((s, l) => s + l.qtyLeft, 0)
    if (qty > available) throw new Error(`Only ${available} grade ${grade} heads in stock.`)
    let left = qty
    for (const lot of lots) {
      if (left === 0) break
      const take = Math.min(lot.qtyLeft, left)
      await db.stockLots.update(lot.id!, { qtyLeft: lot.qtyLeft - take })
      left -= take
    }
    await db.stockMoves.add({ varietyId, grade, qty, reason, note, date: new Date().toISOString() })
  })
}

/** Discards what is left of one lot (e.g. past shelf life). */
export async function discardLot(lot: StockLot): Promise<void> {
  await db.transaction('rw', db.stockLots, db.stockMoves, async () => {
    const fresh = await db.stockLots.get(lot.id!)
    if (!fresh || fresh.qtyLeft === 0) return
    await db.stockLots.update(lot.id!, { qtyLeft: 0 })
    await db.stockMoves.add({
      varietyId: fresh.varietyId,
      grade: fresh.grade,
      qty: fresh.qtyLeft,
      reason: 'spoiled',
      note: `Lot harvested ${fresh.harvestDate}`,
      date: new Date().toISOString(),
    })
  })
}

export interface StockLine {
  varietyId: string
  grade: Grade
  onHand: number
  aged: number // heads past shelf life
  lots: StockLot[] // oldest first
}

/** Stock on hand per variety and grade. */
export async function stockLines(today: string): Promise<StockLine[]> {
  const lots = (await db.stockLots.toArray()).filter((l) => l.qtyLeft > 0)
  const byKey = new Map<string, StockLine>()
  for (const lot of lots.sort((a, b) => a.harvestDate.localeCompare(b.harvestDate))) {
    const key = `${lot.varietyId}-${lot.grade}`
    const line = byKey.get(key) ?? { varietyId: lot.varietyId, grade: lot.grade, onHand: 0, aged: 0, lots: [] }
    line.onHand += lot.qtyLeft
    if (isAged(lot, today)) line.aged += lot.qtyLeft
    line.lots.push(lot)
    byKey.set(key, line)
  }
  return [...byKey.values()].sort((a, b) => a.varietyId.localeCompare(b.varietyId) || a.grade.localeCompare(b.grade))
}

export const isAged = (lot: StockLot, today: string) => daysBetween(lot.harvestDate, today) > SHELF_LIFE_DAYS
