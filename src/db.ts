import Dexie, { type EntityTable, type Table, type Transaction } from 'dexie'

// Local-first database (IndexedDB in the browser). Works with no signal.
// Every record has a random UUID so records made on different devices never clash,
// plus `updatedAt` / `dirty` bookkeeping that the sync engine (sync.ts) uses.
// Hooks at the bottom of this file set those fields automatically on every write.

/** Record id: a UUID, or a fixed key for records two devices must agree on (standing orders). */
export type Id = string

/** Set automatically by the hooks below; screens never need to touch these. */
export interface SyncFields {
  updatedAt?: number // ms since epoch, client clock; newest change wins
  dirty?: 0 | 1 // 1 = changed here and not uploaded yet
}

export type VarietyType = 'romaine' | 'butterhead' | 'oakleaf' | 'lollo' | 'other'
export interface Variety extends SyncFields {
  id?: Id
  name: string
  type: VarietyType
  daysToTransplant: number // sowing (plugs/cubes) -> transplant into the system
  daysToHarvest: number // transplant -> harvest
  pricePerHead: number // normal head
  priceSmall?: number // small head (grade B); unset = suggested from pricePerHead
  pricePerKg?: number // sold loose by weight; unset = suggested from pricePerHead and head weight
  headWeightG?: number // average normal head, grams; unset = typical for the type
  photo?: string // small JPEG data URL, shown on its batches
  archived: boolean
}

export interface Reservoir extends SyncFields {
  id?: Id
  name: string
  volumeL: number
  phMin: number
  phMax: number
  ecMin: number // mS/cm
  ecMax: number
  maxTempC?: number // warm water above this is flagged (root rot risk); default MAX_WATER_TEMP_C
  changeEveryDays: number
  archived: boolean
}

export type SystemType = 'nft' | 'dwc' | 'tower' | 'kratky' | 'other'
export interface GrowSystem extends SyncFields {
  id?: Id
  name: string
  type: SystemType
  plantSites: number
  reservoirId: Id
  archived: boolean
}

export type BatchStage = 'sown' | 'transplanted' | 'harvesting' | 'finished' | 'failed'
export interface Batch extends SyncFields {
  id?: Id
  no?: number // short number shown as #12; see nextNo()
  varietyId: Id
  sowDate: string // YYYY-MM-DD
  plants: number
  seedLot?: string
  notes?: string
  stage: BatchStage
  systemId?: Id
  plantSitesUsed?: number
  transplantDate?: string
  expectedHarvestOverride?: string
  failReason?: string
  createdAt: string // ISO datetime
  group?: Id // set when one batch holds several varieties: the id of its first row (see batchGroups.ts)
}

export type ObservationType = 'pest' | 'disease' | 'tipburn' | 'root' | 'treatment' | 'note'
export interface Observation extends SyncFields {
  id?: Id
  batchId: Id
  date: string // YYYY-MM-DD
  type: ObservationType
  detail: string
}

export type ReadingKind = 'check' | 'corrected'
export interface Reading extends SyncFields {
  id?: Id
  reservoirId: Id
  at: string // ISO datetime
  ph?: number
  ec?: number // mS/cm
  tempC?: number
  /** "check": the first reading of a round; "corrected": taken after adding solution to fix it. */
  kind?: ReadingKind
}

export type ActionType = 'topup' | 'nutrient' | 'ph' | 'change'
export interface ReservoirAction extends SyncFields {
  id?: Id
  reservoirId: Id
  at: string // ISO datetime
  type: ActionType
  product?: string
  amount?: string
}

export interface Task extends SyncFields {
  id?: Id
  title: string
  due: string // ISO datetime
  doneAt?: string
  kind?: 'recheck' | 'batch' // created automatically: out-of-range reading, or a batch's schedule (batchTasks.ts)
  reservoirId?: Id
  batchId?: Id
}

export type Grade = 'A' | 'B'
export interface Harvest extends SyncFields {
  id?: Id
  batchId: Id
  date: string // YYYY-MM-DD
  gradeA: number // heads
  gradeB: number
  rejected: number // heads wasted at harvest
  rejectReason?: string
  orderId?: Id // set when the heads were cut by delivering this order
}

/** Old stock records. LeafLog no longer keeps stock (lettuce is sold straight from the system); kept so old data still syncs. */
export interface StockLot extends SyncFields {
  id?: Id
  varietyId: Id
  grade: Grade
  harvestId: Id
  harvestDate: string // YYYY-MM-DD
  qtyIn: number
  qtyLeft: number
}

export type StockOutReason = 'sold' | 'spoiled' | 'used' | 'counted'
export interface StockMove extends SyncFields {
  id?: Id
  varietyId: Id
  grade: Grade
  date: string // ISO datetime
  qty: number // heads removed
  reason: StockOutReason
  note?: string
}

export type CustomerType = 'restaurant' | 'hotel' | 'household' | 'other'
export type Fulfilment = 'delivery' | 'pickup'

export interface OrderItem {
  varietyId: Id
  grade: Grade // A = normal, B = small
  qty: number // heads, or kg when unit is 'kg'
  price: number // per head, or per kg
  unit?: 'kg' // unset = heads
  heads?: number // kg lines: estimated heads to cut
}

/** Saved once; the app creates the actual order each week (PRD FR-7). */
export interface StandingOrder {
  weekday: number // 0 = Sunday … 6 = Saturday
  items: OrderItem[]
  fulfilment: Fulfilment
  startDate: string // YYYY-MM-DD; no orders are created before this
  active: boolean
}

export interface Customer extends SyncFields {
  id?: Id
  name: string
  type: CustomerType
  phone?: string
  address?: string
  notes?: string
  standing?: StandingOrder
  archived: boolean
}

export type OrderStatus = 'confirmed' | 'packed' | 'delivered' | 'cancelled'
export interface Order extends SyncFields {
  id?: Id
  no?: number // short number shown as #12; see nextNo()
  customerId: Id
  deliveryDate: string // YYYY-MM-DD
  fulfilment: Fulfilment
  items: OrderItem[]
  deliveryFee: number
  notes?: string
  status: OrderStatus
  fromStanding?: boolean
  quickSale?: boolean // sold on the spot from Ready: delivered (and usually paid) at once
  createdAt: string // ISO datetime
  deliveredAt?: string // ISO datetime
}

export type PayMethod = 'cash' | 'transfer' | 'other'
/**
 * Money received from a customer. Not tied to specific orders: payments are
 * applied to that customer's delivered orders oldest first when shown.
 */
export interface Payment extends SyncFields {
  id?: Id
  customerId: Id
  date: string // YYYY-MM-DD
  amount: number
  method: PayMethod
  note?: string
}

export type ExpenseCategory =
  | 'seeds'
  | 'nutrients'
  | 'media'
  | 'electricity'
  | 'water'
  | 'packaging'
  | 'transport'
  | 'labour'
  | 'equipment'
  | 'other'

/** Farm-wide settings: one record, id "farm". Everyone reads them; owners change them. */
export interface FarmSettings extends SyncFields {
  id?: Id
  readingDueHour?: number // 0-23: a tank without a reading by this hour is flagged (default 10)
  // Printed on invoices
  invoiceName?: string // business name; unset = the farm's name
  invoicePhone?: string
  invoiceAddress?: string
  invoiceNote?: string // e.g. bank account for transfers
}

/** Money spent on the farm (PRD FR-9). */
export interface Expense extends SyncFields {
  id?: Id
  date: string // YYYY-MM-DD
  category: ExpenseCategory
  amount: number
  note?: string
}

/**
 * A gallery photo. The record (with a small preview) syncs like any other; the full-size picture
 * is kept in `photoFiles` on the device that took it and in cloud storage at <farm id>/<id>.jpg.
 */
export interface Photo extends SyncFields {
  id?: Id
  addedAt: string // ISO datetime: the gallery shows the newest first
  takenAt?: string // ISO datetime from the file, when the phone gave one
  description?: string
  thumb: string // small JPEG as a data URL, for the grid
  width: number // full-size picture
  height: number
  by?: string // who added it
}

/** Full-size picture of a photo, on this device only. uploaded: 1 once it is in cloud storage. */
export interface PhotoFile {
  id: Id
  blob: Blob
  uploaded: 0 | 1
}

/** Every table that syncs to the cloud. Order matters only for readability. */
export const SYNCED_TABLES = [
  'varieties',
  'reservoirs',
  'systems',
  'batches',
  'observations',
  'readings',
  'reservoirActions',
  'tasks',
  'harvests',
  'stockLots',
  'stockMoves',
  'customers',
  'orders',
  'payments',
  'expenses',
  'settings',
  'photos',
] as const
export type SyncedTable = (typeof SYNCED_TABLES)[number]

/** A local delete waiting to be uploaded. */
export interface Tombstone {
  tbl: SyncedTable
  id: Id
  deletedAt: number
}

/** Small key/value store for sync state (farm, cursor, last sync time). */
export interface Meta {
  key: string
  value: unknown
}

class HydroDB extends Dexie {
  varieties!: EntityTable<Variety, 'id'>
  reservoirs!: EntityTable<Reservoir, 'id'>
  systems!: EntityTable<GrowSystem, 'id'>
  batches!: EntityTable<Batch, 'id'>
  observations!: EntityTable<Observation, 'id'>
  readings!: EntityTable<Reading, 'id'>
  reservoirActions!: EntityTable<ReservoirAction, 'id'>
  tasks!: EntityTable<Task, 'id'>
  harvests!: EntityTable<Harvest, 'id'>
  stockLots!: EntityTable<StockLot, 'id'>
  stockMoves!: EntityTable<StockMove, 'id'>
  customers!: EntityTable<Customer, 'id'>
  orders!: EntityTable<Order, 'id'>
  payments!: EntityTable<Payment, 'id'>
  expenses!: EntityTable<Expense, 'id'>
  settings!: EntityTable<FarmSettings, 'id'>
  photos!: EntityTable<Photo, 'id'>
  photoFiles!: Table<PhotoFile, Id>
  tombstones!: Table<Tombstone, [string, string]>
  meta!: EntityTable<Meta, 'key'>

  constructor() {
    // A new database name: the old 'leaflog' database used counting ids (1, 2, 3…),
    // which clash between devices. migrate.ts copies it across once and leaves it as a backup.
    super('leaflog-sync')
    this.version(1).stores({
      varieties: 'id, dirty',
      reservoirs: 'id, dirty',
      systems: 'id, reservoirId, dirty',
      batches: 'id, stage, varietyId, systemId, no, dirty',
      observations: 'id, batchId, dirty',
      readings: 'id, reservoirId, at, [reservoirId+at], dirty',
      reservoirActions: 'id, reservoirId, at, [reservoirId+at], dirty',
      tasks: 'id, due, dirty',
      harvests: 'id, batchId, date, dirty',
      stockLots: 'id, varietyId, harvestId, harvestDate, dirty',
      stockMoves: 'id, varietyId, date, dirty',
      customers: 'id, dirty',
      orders: 'id, customerId, deliveryDate, status, no, dirty',
      payments: 'id, customerId, date, dirty',
      expenses: 'id, date, category, dirty',
      tombstones: '[tbl+id]',
      meta: 'key',
    })
    // v2: farm settings. Download everything once more, in case another device saved settings
    // while this one still ran a version that skipped them.
    this.version(2)
      .stores({ settings: 'id, dirty' })
      .upgrade((tx) => tx.table('meta').delete('cursor'))
    // v3: gallery. Download everything again, as an older version skipped photo records.
    this.version(3)
      .stores({ photos: 'id, addedAt, dirty', photoFiles: 'id, uploaded' })
      .upgrade((tx) => tx.table('meta').delete('cursor'))
  }
}

export const db = new HydroDB()

/** UUID v4. crypto.randomUUID only exists on https/localhost; this also works over plain http on a LAN. */
export function uuid(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  const b = crypto.getRandomValues(new Uint8Array(16))
  b[6] = (b[6] & 0x0f) | 0x40
  b[8] = (b[8] & 0x3f) | 0x80
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}

/** Next short display number for batches or orders. Two offline devices can pick the same one; it is only a label. */
export async function nextNo(table: 'batches' | 'orders'): Promise<number> {
  const last = (await db.table(table).orderBy('no').last()) as { no?: number } | undefined
  return (last?.no ?? 0) + 1
}

export async function getMeta<T>(key: string): Promise<T | undefined> {
  return (await db.meta.get(key))?.value as T | undefined
}

export async function setMeta(key: string, value: unknown): Promise<void> {
  await db.meta.put({ key, value })
}

// ---------------- Sync bookkeeping hooks ----------------

type FlaggedTx = Transaction & { fromSync?: boolean }

/** Marks a transaction as the sync engine's own, so its writes are not flagged for upload again. */
export function markFromSync(tx: Transaction | null | undefined): void {
  if (tx) (tx as FlaggedTx).fromSync = true
}
const isFromSync = (tx: Transaction) => (tx as FlaggedTx).fromSync === true

let localChangeListener: () => void = () => {}
/** sync.ts registers here to upload soon after the user changes something. */
export function onLocalChange(fn: () => void): void {
  localChangeListener = fn
}

for (const name of SYNCED_TABLES) {
  const table = db.table(name)

  table.hook('creating', function (_key, obj: SyncFields & { id?: Id }, tx) {
    if (!obj.id) obj.id = uuid()
    if (!isFromSync(tx)) {
      // A caller may pre-set updatedAt (1 = generated record that any real change should beat).
      if (obj.updatedAt === undefined) obj.updatedAt = Date.now()
      obj.dirty = 1
      tx.on('complete', () => localChangeListener())
    }
    return obj.id
  })

  table.hook('updating', function (_mods, _key, _obj, tx) {
    if (isFromSync(tx)) return undefined
    tx.on('complete', () => localChangeListener())
    return { updatedAt: Date.now(), dirty: 1 }
  })

  table.hook('deleting', function (key, _obj, tx) {
    if (isFromSync(tx)) return
    const tomb: Tombstone = { tbl: name, id: key as Id, deletedAt: Date.now() }
    // Written after the delete commits, outside its transaction (which doesn't include `tombstones`).
    tx.on('complete', () => {
      void Dexie.ignoreTransaction(() => db.tombstones.put(tomb)).then(() => localChangeListener())
    })
  })
}
