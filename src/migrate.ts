import Dexie from 'dexie'
import { db, getMeta, SYNCED_TABLES, uuid, type SyncedTable } from './db'

const OLD_DB = 'leaflog'
const DONE_KEY = 'migratedFromV1'

/** Fields that point at another table's record, per table. */
const REFS: Partial<Record<SyncedTable, [field: string, target: SyncedTable][]>> = {
  systems: [['reservoirId', 'reservoirs']],
  batches: [
    ['varietyId', 'varieties'],
    ['systemId', 'systems'],
  ],
  observations: [['batchId', 'batches']],
  readings: [['reservoirId', 'reservoirs']],
  reservoirActions: [['reservoirId', 'reservoirs']],
  tasks: [
    ['reservoirId', 'reservoirs'],
    ['batchId', 'batches'],
  ],
  harvests: [['batchId', 'batches']],
  stockLots: [
    ['varietyId', 'varieties'],
    ['harvestId', 'harvests'],
  ],
  stockMoves: [['varietyId', 'varieties']],
  orders: [['customerId', 'customers']],
  payments: [['customerId', 'customers']],
}

type Row = Record<string, unknown> & { id?: unknown }
type Item = Record<string, unknown> & { varietyId?: unknown }

/**
 * One-time copy from the old database (counting ids 1, 2, 3…) to the new one (UUIDs),
 * rewriting every reference. The old database is left untouched as a backup.
 * Returns the number of records copied.
 */
export async function migrateFromV1(): Promise<number> {
  if (await getMeta(DONE_KEY)) return 0
  if (!(await Dexie.exists(OLD_DB))) {
    await db.meta.put({ key: DONE_KEY, value: 'nothing to copy' })
    return 0
  }

  // Open the old database without declaring its schema ("dynamic mode"): read-only use.
  const old = new Dexie(OLD_DB)
  await old.open()
  const data: Partial<Record<SyncedTable, Row[]>> = {}
  try {
    for (const t of old.tables) {
      if ((SYNCED_TABLES as readonly string[]).includes(t.name)) data[t.name as SyncedTable] = (await t.toArray()) as Row[]
    }
  } finally {
    old.close()
  }

  // New id for every old id, per table.
  const ids = new Map<SyncedTable, Map<unknown, string>>()
  for (const name of SYNCED_TABLES) ids.set(name, new Map((data[name] ?? []).map((r) => [r.id, uuid()])))
  // Standing orders get the same fixed id every device would create (see ensureStandingOrders).
  for (const o of data.orders ?? []) {
    if (o.fromStanding) {
      const customer = ids.get('customers')!.get(o.customerId)
      ids.get('orders')!.set(o.id, `standing-${customer}-${o.deliveryDate as string}`)
    }
  }
  const ref = (target: SyncedTable, v: unknown) => (v === undefined || v === null ? undefined : ids.get(target)!.get(v))
  const fixItems = (items: unknown) =>
    Array.isArray(items) ? (items as Item[]).map((i) => ({ ...i, varietyId: ref('varieties', i.varietyId) })) : items

  let count = 0
  await db.transaction('rw', [...SYNCED_TABLES.map((n) => db.table(n)), db.meta], async () => {
    for (const name of SYNCED_TABLES) {
      const rows = (data[name] ?? []).map((r) => {
        const out: Row = { ...r, id: ids.get(name)!.get(r.id) }
        for (const [field, target] of REFS[name] ?? []) {
          if (field in r) out[field] = ref(target, r[field])
        }
        // Batches and orders keep their old number as the short display number.
        if (name === 'batches' || name === 'orders') out.no = r.id
        if (name === 'orders') out.items = fixItems(r.items)
        if (name === 'customers' && r.standing) {
          const s = r.standing as Row
          out.standing = { ...s, items: fixItems(s.items) }
        }
        return out
      })
      if (rows.length) await db.table(name).bulkAdd(rows)
      count += rows.length
    }
    await db.meta.put({ key: DONE_KEY, value: new Date().toISOString() })
  })

  // The "last variety used" shortcut stored the old number id.
  const last = localStorage.getItem('leaflog.lastVarietyId')
  const mapped = last ? ids.get('varieties')!.get(Number(last)) : undefined
  if (mapped) localStorage.setItem('leaflog.lastVarietyId', mapped)

  return count
}
