import Dexie from 'dexie'
import { db, type Batch, type GrowSystem, type Reading, type ReadingKind, type Reservoir, type Variety } from './db'

// ---- Dates (local calendar days as YYYY-MM-DD) ----

export function toISODate(d: Date): string {
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${m}-${day}`
}

export const todayISO = () => toISODate(new Date())

export function addDays(iso: string, n: number): string {
  const [y, m, d] = iso.split('-').map(Number)
  return toISODate(new Date(y, m - 1, d + n))
}

export function daysBetween(from: string, to: string): number {
  const utc = (s: string) => {
    const [y, m, d] = s.split('-').map(Number)
    return Date.UTC(y, m - 1, d)
  }
  return Math.round((utc(to) - utc(from)) / 864e5)
}

export function formatDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
}

export function formatDateTime(isoDateTime: string): string {
  return new Date(isoDateTime).toLocaleString(undefined, {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  })
}

/** "today", "in 3 days", "2 days ago" */
export function relativeDays(iso: string, today = todayISO()): string {
  const n = daysBetween(today, iso)
  if (n === 0) return 'today'
  if (n === 1) return 'tomorrow'
  if (n === -1) return 'yesterday'
  return n > 0 ? `in ${n} days` : `${-n} days ago`
}

// ---- Batches ----

export const isGrowing = (b: Batch) => b.stage === 'transplanted' || b.stage === 'harvesting'
export const isClosed = (b: Batch) => b.stage === 'finished' || b.stage === 'failed'

export function expectedTransplant(b: Batch, v: Variety): string {
  return addDays(b.sowDate, v.daysToTransplant)
}

export function expectedHarvest(b: Batch, v: Variety): string {
  return b.expectedHarvestOverride ?? addDays(b.transplantDate ?? expectedTransplant(b, v), v.daysToHarvest)
}

export type StageLabel = 'Sown' | 'Growing' | 'Ready to sell' | 'Selling' | 'Finished' | 'Failed'

/** A fully grown crop is "Ready to sell"; once the first heads have gone it is "Selling". */
export function stageLabel(b: Batch, v: Variety, today = todayISO()): StageLabel {
  switch (b.stage) {
    case 'sown':
      return 'Sown'
    case 'transplanted':
      return expectedHarvest(b, v) <= today ? 'Ready to sell' : 'Growing'
    case 'harvesting':
      return 'Selling'
    case 'finished':
      return 'Finished'
    case 'failed':
      return 'Failed'
  }
}

/** Plant sites still free in a system, ignoring one batch (the one being edited). */
export function freeSites(system: GrowSystem, batches: Batch[], ignoreBatchId?: string): number {
  const used = batches
    .filter((b) => b.systemId === system.id && isGrowing(b) && b.id !== ignoreBatchId)
    .reduce((sum, b) => sum + (b.plantSitesUsed ?? 0), 0)
  return system.plantSites - used
}

// ---- Reservoirs ----

/** Default water limit for a tank; each tank can have its own (Setup → Reservoirs). */
export const MAX_WATER_TEMP_C = 24

export const maxWaterTemp = (res: Pick<Reservoir, 'maxTempC'>) => res.maxTempC ?? MAX_WATER_TEMP_C

/** Problems with a reading against its reservoir's targets; empty = all in range. */
export function readingIssues(r: Reading, res: Reservoir): string[] {
  const issues: string[] = []
  if (r.ph !== undefined && (r.ph < res.phMin || r.ph > res.phMax)) {
    issues.push(`pH ${r.ph} ${r.ph < res.phMin ? 'low' : 'high'}`)
  }
  if (r.ec !== undefined && (r.ec < res.ecMin || r.ec > res.ecMax)) {
    issues.push(`EC ${r.ec} ${r.ec < res.ecMin ? 'low' : 'high'}`)
  }
  if (r.tempC !== undefined && r.tempC > maxWaterTemp(res)) {
    issues.push(`water ${r.tempC} °C, above ${maxWaterTemp(res)} °C (root rot risk)`)
  }
  return issues
}

/** Default hour after which a missing daily reading is flagged (PRD FR-12: 10:00); farms can change it in Settings. */
export const DEFAULT_READING_DUE_HOUR = 10

/** The farm's reading time (Settings), or the default. */
export async function readingDueHour(): Promise<number> {
  return (await db.settings.get('farm'))?.readingDueHour ?? DEFAULT_READING_DUE_HOUR
}

export async function latestReading(reservoirId: string): Promise<Reading | undefined> {
  return db.readings
    .where('[reservoirId+at]')
    .between([reservoirId, Dexie.minKey], [reservoirId, Dexie.maxKey])
    .last()
}

export async function lastFullChange(reservoirId: string) {
  const actions = await db.reservoirActions
    .where('[reservoirId+at]')
    .between([reservoirId, Dexie.minKey], [reservoirId, Dexie.maxKey])
    .toArray()
  return actions.filter((a) => a.type === 'change').at(-1)
}

export interface ReservoirStatus {
  res: Reservoir
  latest?: Reading
  issues: string[] // problems in the latest reading
  readToday: boolean
  changeDue?: string // YYYY-MM-DD; undefined = no full change logged yet
  firstToday?: KindedReading // today's first check
  correctedToday?: KindedReading // today's latest reading after correcting
}

// ---- First check and after correction ----

export const READING_KIND_LABEL: Record<ReadingKind, string> = {
  check: 'First check',
  corrected: 'After correction',
}

export type KindedReading = Reading & { kind: ReadingKind }

/**
 * Gives every reading its kind. Readings saved before kinds existed: the day's first reading is
 * the check and any later one that day counts as after correction. Expects readings sorted by time.
 */
export function withKinds(readings: Reading[]): KindedReading[] {
  const seenDay = new Set<string>()
  return readings.map((r) => {
    const day = `${r.reservoirId}-${toISODate(new Date(r.at))}`
    const kind = r.kind ?? (seenDay.has(day) ? 'corrected' : 'check')
    seenDay.add(day)
    return { ...r, kind }
  })
}

/** Today's first check and latest after-correction reading, from one tank's readings sorted by time. */
export function todaysRound(readings: Reading[], today: string) {
  const list = withKinds(readings.filter((r) => toISODate(new Date(r.at)) === today))
  return {
    firstToday: list.find((r) => r.kind === 'check'),
    correctedToday: list.filter((r) => r.kind === 'corrected').at(-1),
  }
}

/** What the next reading probably is: after correction if today's last one was out of range. */
export function nextReadingKind(readings: Reading[], res: Reservoir, today: string): ReadingKind {
  const last = readings.filter((r) => toISODate(new Date(r.at)) === today).at(-1)
  return last && readingIssues(last, res).length > 0 ? 'corrected' : 'check'
}

/** Current state of every active reservoir, for the dashboard and the reservoir list. */
export async function reservoirStatuses(): Promise<ReservoirStatus[]> {
  const today = todayISO()
  const list = (await db.reservoirs.toArray()).filter((r) => !r.archived)
  return Promise.all(
    list.map(async (res) => {
      const latest = await latestReading(res.id!)
      const change = await lastFullChange(res.id!)
      const todays = await db.readings
        .where('[reservoirId+at]')
        .between([res.id!, new Date(`${today}T00:00:00`).toISOString()], [res.id!, Dexie.maxKey])
        .toArray()
      return {
        res,
        latest,
        issues: latest ? readingIssues(latest, res) : [],
        readToday: latest !== undefined && toISODate(new Date(latest.at)) === today,
        changeDue: change ? addDays(toISODate(new Date(change.at)), res.changeEveryDays) : undefined,
        ...todaysRound(todays, today),
      }
    }),
  )
}

/**
 * Saves a reading. Out of range: adds a "recheck in 2 hours" task.
 * In range: closes any open recheck tasks for that reservoir, since the problem is fixed.
 */
export async function logReading(reading: Omit<Reading, 'id'>): Promise<string[]> {
  const res = await db.reservoirs.get(reading.reservoirId)
  const issues = res ? readingIssues(reading, res) : []
  await db.transaction('rw', db.readings, db.tasks, async () => {
    await db.readings.add(reading)
    if (!res) return
    if (issues.length > 0) {
      await db.tasks.add({
        title: `Recheck ${res.name}: ${issues.join(', ')}`,
        due: new Date(Date.parse(reading.at) + 2 * 3600e3).toISOString(),
        kind: 'recheck',
        reservoirId: res.id,
      })
    } else {
      await db.tasks
        .filter((t) => t.kind === 'recheck' && t.reservoirId === res.id && !t.doneAt)
        .modify({ doneAt: reading.at })
    }
  })
  return issues
}

// ---- Forms ----

/** Parses a number typed on a phone keypad; accepts "6,2" as 6.2. */
export function parseNum(s: string): number | undefined {
  const t = s.trim().replace(',', '.')
  if (!t) return undefined
  const n = Number(t)
  return Number.isFinite(n) ? n : undefined
}
