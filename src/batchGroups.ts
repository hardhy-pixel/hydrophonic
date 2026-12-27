import type { Batch, Harvest } from './db'
import { isClosed } from './logic'
import { plantsIn, plantsLeft } from './harvest'

// One batch can hold several varieties (e.g. romaine red, romaine green, butterhead). Each variety
// is its own batch row so selling and counts work per variety; the rows share the batch number,
// sowing date and system, and `group` (the id of the first row) ties them together.

export const groupKey = (b: Batch) => b.group ?? b.id!
export const isMainRow = (b: Batch) => !b.group || b.group === b.id

/** All rows of the batch this row belongs to, the first row first. */
export function groupOf(b: Batch, all: Batch[]): Batch[] {
  if (!b.group) return [b]
  const rows = all.filter((x) => x.group === b.group)
  return rows.sort((x, y) => (x.id === b.group ? -1 : y.id === b.group ? 1 : 0))
}

/** Batches grouped, in the order of their first row. */
export function groupBatches(batches: Batch[]): Batch[][] {
  const groups = new Map<string, Batch[]>()
  for (const b of batches) {
    const k = groupKey(b)
    groups.set(k, [...(groups.get(k) ?? []), b])
  }
  return [...groups.entries()].map(([k, rows]) => rows.sort((x, y) => (x.id === k ? -1 : y.id === k ? 1 : 0)))
}

const LEVEL: Record<Batch['stage'], number> = { sown: 0, transplanted: 1, harvesting: 2, finished: 3, failed: 4 }

/** The row whose stage stands for the whole batch: the furthest along that is still open. */
export function leadRow(rows: Batch[]): Batch {
  const open = rows.filter((b) => !isClosed(b))
  const pool = open.length ? open : rows
  return pool.reduce((a, b) => (LEVEL[b.stage] > LEVEL[a.stage] ? b : a))
}

export interface RowCounts {
  planted: number
  left: number
  sold: number
  damaged: number
}

/** Plants and heads of one row. Before transplant all plants are still "left" (in plugs). */
export function rowCounts(b: Batch, harvests: Harvest[]): RowCounts {
  const own = harvests.filter((h) => h.batchId === b.id)
  return {
    planted: b.stage === 'sown' ? b.plants : plantsIn(b),
    left: isClosed(b) ? 0 : b.stage === 'sown' ? b.plants : plantsLeft(b, harvests),
    sold: own.reduce((s, h) => s + h.gradeA + h.gradeB, 0),
    damaged: own.reduce((s, h) => s + h.rejected, 0),
  }
}

export function sumCounts(list: RowCounts[]): RowCounts {
  return list.reduce(
    (t, c) => ({ planted: t.planted + c.planted, left: t.left + c.left, sold: t.sold + c.sold, damaged: t.damaged + c.damaged }),
    { planted: 0, left: 0, sold: 0, damaged: 0 },
  )
}
