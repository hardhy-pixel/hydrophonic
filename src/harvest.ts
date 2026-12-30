import { syncBatchTasks } from './batchTasks'
import { db, type Batch, type Grade, type Harvest, type Order, type Variety } from './db'
import { addDays, expectedHarvest, formatDate, isGrowing, todayISO } from './logic'
import { itemHeads } from './pricing'

// Lettuce is sold straight from the growing system when it is ready: there is no stock.
// A batch's "plants left" are the plants put in the system minus the heads already cut.
// Delivering an order cuts its heads from the ready batches of that variety. Batches still
// growing (ready date not reached) can't be sold from; adjust the ready date if they grew faster.

export const plantsIn = (b: Batch) => b.plantSitesUsed ?? b.plants

const cut = (h: Harvest) => h.gradeA + h.gradeB + h.rejected

export function plantsLeft(b: Batch, harvests: Harvest[]): number {
  return Math.max(0, plantsIn(b) - harvests.filter((h) => h.batchId === b.id).reduce((s, h) => s + cut(h), 0))
}

export interface InSystem {
  batch: Batch
  variety: Variety
  left: number
  readyDate: string
  planted: number // plants put in the system
  sold: number // heads cut for sale (grade A + B)
  damaged: number // heads thrown away at harvest
}

/** Batches in the system with plants still to cut, soonest ready first. */
export async function batchesInSystem(): Promise<InSystem[]> {
  const [batches, varieties, harvests] = await Promise.all([
    db.batches.filter(isGrowing).toArray(),
    db.varieties.toArray(),
    db.harvests.toArray(),
  ])
  return inSystem(batches, varieties, harvests)
}

function inSystem(batches: Batch[], varieties: Variety[], harvests: Harvest[]): InSystem[] {
  return batches
    .filter(isGrowing)
    .flatMap((batch) => {
      const variety = varieties.find((v) => v.id === batch.varietyId)
      const left = plantsLeft(batch, harvests)
      if (!variety || left === 0) return []
      const own = harvests.filter((h) => h.batchId === batch.id)
      return [
        {
          batch,
          variety,
          left,
          readyDate: expectedHarvest(batch, variety),
          planted: plantsIn(batch),
          sold: own.reduce((s, h) => s + h.gradeA + h.gradeB, 0),
          damaged: own.reduce((s, h) => s + h.rejected, 0),
        },
      ]
    })
    .sort((a, b) => a.readyDate.localeCompare(b.readyDate) || a.batch.sowDate.localeCompare(b.batch.sowDate))
}

export interface ReadyLine {
  variety: Variety
  readyNow: number
  thisWeek: number // ready within the next 7 days, not yet ready
  later: number
  batches: InSystem[]
}

/** Plants in the system per variety: ready now, ready this week, later. */
export function readyByVariety(list: InSystem[], today: string): ReadyLine[] {
  const week = addDays(today, 7)
  const map = new Map<string, ReadyLine>()
  for (const item of list) {
    const id = item.variety.id!
    const line = map.get(id) ?? { variety: item.variety, readyNow: 0, thisWeek: 0, later: 0, batches: [] }
    if (item.readyDate <= today) line.readyNow += item.left
    else if (item.readyDate <= week) line.thisWeek += item.left
    else line.later += item.left
    line.batches.push(item)
    map.set(id, line)
  }
  return [...map.values()].sort((a, b) => a.variety.name.localeCompare(b.variety.name))
}

/** Stage after a cut: finished when nothing is left (frees the plant sites), else harvesting. */
async function updateStage(batchId: string, finish: boolean): Promise<void> {
  const batch = await db.batches.get(batchId)
  if (!batch) return
  const harvests = await db.harvests.where('batchId').equals(batchId).toArray()
  const done = finish || plantsLeft(batch, harvests) === 0
  await db.batches.update(batchId, { stage: done ? 'finished' : 'harvesting' })
}

export interface HarvestInput {
  date: string
  gradeA: number
  gradeB: number
  rejected: number
  rejectReason?: string
  finish: boolean // last cut: close the batch and free its plant sites
}

/** Records heads cut from a batch by hand (sold at the farm, market, or thrown away). */
export async function logHarvest(batch: Batch, input: HarvestInput): Promise<void> {
  const variety = await db.varieties.get(batch.varietyId)
  const ready = variety ? expectedHarvest(batch, variety) : input.date
  if (input.gradeA + input.gradeB > 0 && input.date < ready)
    throw new Error(`Not ready to sell until ${formatDate(ready)}. Before then you can only log damaged plants (rejected).`)
  await db.transaction('rw', db.harvests, db.batches, async () => {
    await db.harvests.add({
      batchId: batch.id!,
      date: input.date,
      gradeA: input.gradeA,
      gradeB: input.gradeB,
      rejected: input.rejected,
      rejectReason: input.rejected > 0 ? input.rejectReason : undefined,
    })
    await updateStage(batch.id!, input.finish)
  })
  await syncBatchTasks(batch.id!)
}

/** Removes a mistaken harvest. Harvests made by delivering an order can't be undone here. */
export async function undoHarvest(harvest: Harvest): Promise<boolean> {
  if (harvest.orderId) return false
  await db.transaction('rw', db.harvests, db.batches, async () => {
    await db.harvests.delete(harvest.id!)
    const batch = await db.batches.get(harvest.batchId)
    if (!batch || (batch.stage !== 'harvesting' && batch.stage !== 'finished')) return
    const remaining = await db.harvests.where('batchId').equals(harvest.batchId).count()
    await db.batches.update(batch.id!, { stage: remaining === 0 ? 'transplanted' : 'harvesting' })
  })
  await syncBatchTasks(harvest.batchId)
  return true
}

/**
 * Puts an order's heads back into the system: deletes the harvests it logged and reopens the
 * batches. Runs inside the caller's transaction (harvests, batches). Returns the batches touched.
 */
export async function unharvestOrder(orderId: string): Promise<string[]> {
  const cut = await db.harvests.filter((h) => h.orderId === orderId).toArray()
  await db.harvests.bulkDelete(cut.map((h) => h.id!))
  const batchIds = [...new Set(cut.map((h) => h.batchId))]
  for (const id of batchIds) {
    const batch = await db.batches.get(id)
    if (!batch || (batch.stage !== 'harvesting' && batch.stage !== 'finished')) continue
    const remaining = await db.harvests.where('batchId').equals(id).count()
    await db.batches.update(id, { stage: remaining === 0 ? 'transplanted' : 'harvesting' })
  }
  return batchIds
}

/**
 * Cuts an order's heads from the system: for each variety, only from batches that are ready
 * (ready date today or earlier), oldest first. All or nothing: if any variety is short, nothing
 * changes and the error says which.
 * Runs inside the caller's transaction (orders, harvests, batches, varieties).
 * Returns the batches it cut from.
 */
export async function harvestForOrder(order: Order, varietyName: (id: string) => string): Promise<string[]> {
  const date = todayISO()
  const [batches, varieties, harvests] = await Promise.all([
    db.batches.toArray(),
    db.varieties.toArray(),
    db.harvests.toArray(),
  ])
  const all = inSystem(batches, varieties, harvests)
  const list = all.filter((i) => i.readyDate <= date)
  const left = new Map(list.map((i) => [i.batch.id!, i.left]))

  // Heads per variety and grade, then which batch each comes from.
  const need = new Map<string, { varietyId: string; grade: Grade; qty: number }>()
  for (const i of order.items) {
    const key = `${i.varietyId}-${i.grade}`
    const cur = need.get(key) ?? { varietyId: i.varietyId, grade: i.grade, qty: 0 }
    cur.qty += itemHeads(i)
    need.set(key, cur)
  }
  const cuts = new Map<string, { A: number; B: number }>()
  const short: string[] = []
  for (const line of need.values()) {
    let qty = line.qty
    for (const item of list.filter((i) => i.variety.id === line.varietyId)) {
      if (qty === 0) break
      const take = Math.min(qty, left.get(item.batch.id!)!)
      if (take === 0) continue
      left.set(item.batch.id!, left.get(item.batch.id!)! - take)
      const c = cuts.get(item.batch.id!) ?? { A: 0, B: 0 }
      c[line.grade] += take
      cuts.set(item.batch.id!, c)
      qty -= take
    }
    if (qty > 0) {
      const growing = all.filter((i) => i.variety.id === line.varietyId && i.readyDate > date)
      const later = growing.length
        ? ` (${growing.reduce((s, i) => s + i.left, 0)} still growing, first ready ${formatDate(growing[0].readyDate)})`
        : ''
      short.push(`${varietyName(line.varietyId)}: needs ${line.qty}, only ${line.qty - qty} ready to sell${later}`)
    }
  }
  if (short.length) throw new Error(`Not enough ready lettuce. ${short.join('; ')}.`)

  for (const [batchId, c] of cuts) {
    await db.harvests.add({ batchId, date, gradeA: c.A, gradeB: c.B, rejected: 0, orderId: order.id })
    await updateStage(batchId, false)
  }
  return [...cuts.keys()]
}
