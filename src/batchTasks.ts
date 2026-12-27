import { db, type Batch, type Variety } from './db'
import { addDays, expectedHarvest, expectedTransplant, isClosed, todayISO } from './logic'

/**
 * Automatic tasks for a batch, worked out from its variety's growing days.
 *
 * Each step has a fixed task id (`batch-<batchId>-<step>`), so running this again, or on
 * another device, updates the same task instead of adding a copy.
 * Nursery steps are created when the batch is sown; growing steps when it is transplanted
 * (their dates depend on the real transplant date). When a batch moves on, open tasks from
 * the stage it left are ticked off; when it finishes or fails, its open tasks are removed.
 */

type StepStage = 'sown' | 'transplanted'
export interface BatchStep {
  step: string
  stage: StepStage
  date: string // YYYY-MM-DD
  title: string
  /** Always created, even if its date has already passed (transplant, harvest). */
  milestone?: boolean
}

/** Tasks are due at the end of their day, like tasks added by hand. */
const DUE_HOUR = 18

export const batchTaskId = (batchId: string, step: string) => `batch-${batchId}-${step}`

function dueAt(date: string): string {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(y, m - 1, d, DUE_HOUR).toISOString()
}

export function batchSchedule(b: Batch, v: Variety, label?: string): BatchStep[] {
  const name = `#${b.no ?? ''} ${label ?? v.name}`
  const transplant = b.transplantDate ?? expectedTransplant(b, v)
  const harvest = expectedHarvest(b, v)
  const steps: BatchStep[] = []

  // Nursery: seed to seedling
  if (v.daysToTransplant >= 5) {
    steps.push({ step: 'germination', stage: 'sown', date: addDays(b.sowDate, 3), title: `Check germination of ${name}: count gaps, watch for damping-off` })
  }
  if (v.daysToTransplant >= 10) {
    steps.push({ step: 'seedling-feed', stage: 'sown', date: addDays(b.sowDate, 7), title: `Start seedling feed for ${name} (half-strength nutrient)` })
  }
  steps.push({ step: 'prepare', stage: 'sown', date: addDays(transplant, -1), title: `Get ready to transplant ${name}: free plant sites, check the reservoir` })
  steps.push({ step: 'transplant', stage: 'sown', date: transplant, title: `Transplant ${name} into the system`, milestone: true })

  // Growing: in the system until harvest
  steps.push({ step: 'roots', stage: 'transplanted', date: addDays(transplant, 3), title: `Check ${name} after transplant: roots reach the water, no wilting` })
  if (v.daysToHarvest >= 14) {
    steps.push({ step: 'midway', stage: 'transplanted', date: addDays(transplant, Math.round(v.daysToHarvest / 2)), title: `Mid-grow check of ${name}: tipburn, pests, spacing` })
  }
  if (v.daysToHarvest >= 7) {
    steps.push({ step: 'harvest-prep', stage: 'transplanted', date: addDays(harvest, -2), title: `${name} ready to sell in 2 days: match orders, get boxes and bags ready` })
  }
  steps.push({ step: 'harvest', stage: 'transplanted', date: harvest, title: `Ready to sell: ${name}`, milestone: true })
  return steps
}

const LEVEL: Record<Batch['stage'], number> = { sown: 0, transplanted: 1, harvesting: 2, finished: 3, failed: 3 }
const STEP_LEVEL: Record<StepStage, number> = { sown: 0, transplanted: 1 }

/**
 * Brings a batch's automatic tasks in line with the batch. Call after any change to it.
 * `createOnly` adds missing tasks and changes nothing else (used at start-up, when this
 * device may not have the latest data from the cloud yet).
 */
export async function syncBatchTasks(batchId: string, { createOnly = false } = {}): Promise<void> {
  await db.transaction('rw', db.batches, db.varieties, db.tasks, async () => {
    let b = await db.batches.get(batchId)
    // A batch with several varieties keeps one schedule, on its first row.
    if (b?.group && b.group !== b.id) {
      if (!createOnly) {
        const own = await db.tasks.where('id').startsWith(batchTaskId(batchId, '')).toArray()
        await db.tasks.bulkDelete(own.filter((t) => !t.doneAt).map((t) => t.id!))
      }
      batchId = b.group
      b = await db.batches.get(batchId)
    }
    const v = b && (await db.varieties.get(b.varietyId))
    if (!b || !v) return
    const rows = b.group ? await db.batches.filter((x) => x.group === b!.group).toArray() : [b]
    const open = rows.filter((x) => !isClosed(x))
    const existing = new Map(
      (await db.tasks.where('id').startsWith(batchTaskId(batchId, '')).toArray()).map((t) => [t.id!, t]),
    )
    if (open.length === 0) {
      if (!createOnly) await db.tasks.bulkDelete([...existing.values()].filter((t) => !t.doneAt).map((t) => t.id!))
      return
    }
    const level = Math.min(...open.map((x) => LEVEL[x.stage]))
    const today = todayISO()
    const now = new Date().toISOString()
    for (const s of batchSchedule(b, v, rows.length > 1 ? `(${rows.length} varieties)` : undefined)) {
      const id = batchTaskId(batchId, s.step)
      const task = existing.get(id)
      const stepLevel = STEP_LEVEL[s.stage]
      if (stepLevel < level) {
        // The batch has moved past this step.
        if (task && !task.doneAt && !createOnly) await db.tasks.update(id, { doneAt: now })
        continue
      }
      if (stepLevel > level) continue // not reached yet
      const due = dueAt(s.date)
      if (!task) {
        if (!s.milestone && s.date < today) continue // a check that is already past: skip it
        // updatedAt 1 marks it as generated, so any real edit from another device wins.
        await db.tasks.add({ id, title: s.title, due, kind: 'batch', batchId, updatedAt: 1 })
      } else if (!task.doneAt && !createOnly && (task.due !== due || task.title !== s.title)) {
        await db.tasks.update(id, { due, title: s.title })
      } else if (!task.doneAt && createOnly && task.title !== s.title) {
        // Wording changed in a new app version: every device writes the same title, so this is safe at start-up.
        await db.tasks.update(id, { title: s.title })
      }
    }
  })
}

/** Adds any missing automatic tasks for open batches (run once at start-up). */
export async function backfillBatchTasks(): Promise<void> {
  const open = await db.batches.filter((b) => !isClosed(b)).primaryKeys()
  for (const id of open) if (id) await syncBatchTasks(id, { createOnly: true })
}
