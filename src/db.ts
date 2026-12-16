import Dexie, { type EntityTable } from 'dexie'

// Local-first database (IndexedDB in the browser). Works with no signal.
// Cloud sync (Supabase) is planned for a later step; keep these shapes close
// to the PRD's data model so they map 1:1 to tables there.

export type VarietyType = 'romaine' | 'butterhead' | 'oakleaf' | 'lollo' | 'other'
export interface Variety {
  id?: number
  name: string
  type: VarietyType
  daysToTransplant: number // sowing (plugs/cubes) -> transplant into the system
  daysToHarvest: number // transplant -> harvest
  pricePerHead: number
  archived: boolean
}

export interface Reservoir {
  id?: number
  name: string
  volumeL: number
  phMin: number
  phMax: number
  ecMin: number // mS/cm
  ecMax: number
  changeEveryDays: number
  archived: boolean
}

export type SystemType = 'nft' | 'dwc' | 'tower' | 'kratky' | 'other'
export interface GrowSystem {
  id?: number
  name: string
  type: SystemType
  plantSites: number
  reservoirId: number
  archived: boolean
}

export type BatchStage = 'sown' | 'transplanted' | 'harvesting' | 'finished' | 'failed'
export interface Batch {
  id?: number
  varietyId: number
  sowDate: string // YYYY-MM-DD
  plants: number
  seedLot?: string
  notes?: string
  stage: BatchStage
  systemId?: number
  plantSitesUsed?: number
  transplantDate?: string
  expectedHarvestOverride?: string
  failReason?: string
  createdAt: string // ISO datetime
}

export type ObservationType = 'pest' | 'disease' | 'tipburn' | 'root' | 'treatment' | 'note'
export interface Observation {
  id?: number
  batchId: number
  date: string // YYYY-MM-DD
  type: ObservationType
  detail: string
}

export interface Reading {
  id?: number
  reservoirId: number
  at: string // ISO datetime
  ph?: number
  ec?: number // mS/cm
  tempC?: number
}

export type ActionType = 'topup' | 'nutrient' | 'ph' | 'change'
export interface ReservoirAction {
  id?: number
  reservoirId: number
  at: string // ISO datetime
  type: ActionType
  product?: string
  amount?: string
}

export interface Task {
  id?: number
  title: string
  due: string // ISO datetime
  doneAt?: string
  kind?: 'recheck' // created automatically by an out-of-range reading
  reservoirId?: number
  batchId?: number
}

export type Grade = 'A' | 'B'
export interface Harvest {
  id?: number
  batchId: number
  date: string // YYYY-MM-DD
  gradeA: number // heads
  gradeB: number
  rejected: number // heads wasted at harvest
  rejectReason?: string
}

/** Heads of one variety and grade from one harvest; sold or discarded oldest first. */
export interface StockLot {
  id?: number
  varietyId: number
  grade: Grade
  harvestId: number
  harvestDate: string // YYYY-MM-DD
  qtyIn: number
  qtyLeft: number
}

export type StockOutReason = 'sold' | 'spoiled' | 'used' | 'counted'
export interface StockMove {
  id?: number
  varietyId: number
  grade: Grade
  date: string // ISO datetime
  qty: number // heads removed
  reason: StockOutReason
  note?: string
}

export type CustomerType = 'restaurant' | 'hotel' | 'household' | 'other'
export type Fulfilment = 'delivery' | 'pickup'

export interface OrderItem {
  varietyId: number
  grade: Grade
  qty: number // heads
  price: number // per head
}

/** Saved once; the app creates the actual order each week (PRD FR-7). */
export interface StandingOrder {
  weekday: number // 0 = Sunday … 6 = Saturday
  items: OrderItem[]
  fulfilment: Fulfilment
  startDate: string // YYYY-MM-DD; no orders are created before this
  active: boolean
}

export interface Customer {
  id?: number
  name: string
  type: CustomerType
  phone?: string
  address?: string
  notes?: string
  standing?: StandingOrder
  archived: boolean
}

export type OrderStatus = 'confirmed' | 'packed' | 'delivered' | 'cancelled'
export interface Order {
  id?: number
  customerId: number
  deliveryDate: string // YYYY-MM-DD
  fulfilment: Fulfilment
  items: OrderItem[]
  deliveryFee: number
  notes?: string
  status: OrderStatus
  fromStanding?: boolean
  createdAt: string // ISO datetime
  deliveredAt?: string // ISO datetime
}

export type PayMethod = 'cash' | 'transfer' | 'other'
/**
 * Money received from a customer. Not tied to specific orders: payments are
 * applied to that customer's delivered orders oldest first when shown.
 */
export interface Payment {
  id?: number
  customerId: number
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

/** Money spent on the farm (PRD FR-9). */
export interface Expense {
  id?: number
  date: string // YYYY-MM-DD
  category: ExpenseCategory
  amount: number
  note?: string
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

  constructor() {
    super('leaflog')
    this.version(1).stores({
      varieties: '++id',
      reservoirs: '++id',
      systems: '++id, reservoirId',
      batches: '++id, stage, varietyId, systemId',
      observations: '++id, batchId',
      readings: '++id, reservoirId, at, [reservoirId+at]',
      reservoirActions: '++id, reservoirId, at, [reservoirId+at]',
      tasks: '++id, due',
    })
    // v2: harvests and stock (FR-4, FR-5). Existing data is kept.
    this.version(2).stores({
      harvests: '++id, batchId, date',
      stockLots: '++id, varietyId, harvestId, harvestDate',
      stockMoves: '++id, varietyId, date',
    })
    // v3: customers, orders, payments (FR-6, FR-7, FR-8).
    this.version(3).stores({
      customers: '++id',
      orders: '++id, customerId, deliveryDate, status',
      payments: '++id, customerId, date',
    })
    // v4: expenses (FR-9).
    this.version(4).stores({
      expenses: '++id, date, category',
    })
  }
}

export const db = new HydroDB()
