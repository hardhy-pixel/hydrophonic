import { createClient, type Session } from '@supabase/supabase-js'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { db, getMeta, markFromSync, onLocalChange, setMeta, SYNCED_TABLES, type SyncedTable } from './db'

// Cloud sync with Supabase. The app always reads and writes the local database;
// this module copies changes up ("push") and other devices' changes down ("pull").
//
// Cloud side (see supabase/migrations): one `records` table holding every synced record as
// JSON, keyed by farm + table + id. Each write gets an increasing `seq`, which is how a device
// asks "what changed since I last looked?". When two devices change the same record, the change
// with the newer `updatedAt` wins, on the server and here.

const URL = import.meta.env.VITE_SUPABASE_URL as string | undefined
const KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined

/** False when the build has no Supabase settings: the app then runs local-only. */
export const cloudConfigured = Boolean(URL && KEY)
export const supabase = cloudConfigured ? createClient(URL!, KEY!) : null

/** super_admin: everything and manages access. owner: everything else. helper: no money. */
export type Role = 'super_admin' | 'owner' | 'helper'

export const ROLE_LABEL: Record<Role, string> = {
  super_admin: 'Super admin',
  owner: 'Owner',
  helper: 'Helper',
}

/** Which farm this device syncs with, and as whom. Stored in the local meta table. */
export interface FarmLink {
  farmId: string
  farmName: string
  role: Role
  userId: string
  email: string
}

/** Records helpers may not see (enforced by the server; the app hides them too). */
export const OWNER_ONLY_TABLES: readonly SyncedTable[] = ['payments', 'expenses']

const PAGE = 500
const LINK_KEY = 'farm'
const CURSOR_KEY = 'cursor'
const LAST_SYNC_KEY = 'lastSync'
// Bumped when what the server sends changes, so devices download everything again once.
// 2: through pull_records(), which leaves prices out for helpers.
const PULL_FORMAT_KEY = 'pullFormat'
const PULL_FORMAT = 2

// ---------------- Status store (for the UI) ----------------

export type SyncStatus = 'off' | 'signed-out' | 'idle' | 'syncing' | 'offline' | 'error'
export interface SyncState {
  status: SyncStatus
  message?: string
  lastSync?: number
  pending: number // local changes not uploaded yet
  link?: FarmLink
}

let state: SyncState = { status: cloudConfigured ? 'idle' : 'off', pending: 0 }
const listeners = new Set<() => void>()
function setState(patch: Partial<SyncState>) {
  state = { ...state, ...patch }
  for (const l of listeners) l()
}

export function useSyncState(): SyncState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => state,
  )
}

/** The signed-in Supabase session, kept current. */
export function useSession(): Session | null | undefined {
  const [session, setSession] = useState<Session | null | undefined>(supabase ? undefined : null)
  useEffect(() => {
    if (!supabase) return
    void supabase.auth.getSession().then(({ data }) => setSession(data.session))
    const { data } = supabase.auth.onAuthStateChange((_event, s) => setSession(s))
    return () => data.subscription.unsubscribe()
  }, [])
  return session
}

/** True when this device is linked to a farm as a helper: money screens are hidden. */
export function useIsHelper(): boolean {
  return useSyncState().link?.role === 'helper'
}

/** True when the signed-in person is the farm's super admin: they manage who has access. */
export function useIsAdmin(): boolean {
  return useSyncState().link?.role === 'super_admin'
}

/** The name the person chose, or the start of their email. */
export function displayName(session: Session | null | undefined): string {
  const name = (session?.user.user_metadata as { name?: string } | undefined)?.name?.trim()
  return name || (session?.user.email ?? '').split('@')[0]
}

/** Saves the person's name on their account and on every farm they belong to. */
export async function setMyName(name: string): Promise<void> {
  const client = supabase!
  const { error } = await client.auth.updateUser({ data: { name: name.trim() } })
  if (error) throw new Error(error.message)
  const r = await client.rpc('set_my_name', { p_name: name.trim() })
  if (r.error) throw new Error(r.error.message)
}

// ---------------- Push / pull ----------------

type LocalRow = Record<string, unknown> & { id: string; updatedAt?: number; dirty?: 0 | 1 }
export interface CloudRow {
  tbl: string
  id: string
  data: Record<string, unknown>
  updated_at: number
  deleted: boolean
  seq: number
}

function tablesFor(link: FarmLink): readonly SyncedTable[] {
  return link.role !== 'helper' ? SYNCED_TABLES : SYNCED_TABLES.filter((t) => !OWNER_ONLY_TABLES.includes(t))
}

const PHOTO_BUCKET = 'photos'
const photoPath = (farmId: string, id: string) => `${farmId}/${id}.jpg`

/** Uploads full-size gallery pictures that are only on this device. */
async function pushPhotoFiles(link: FarmLink): Promise<void> {
  const bucket = supabase!.storage.from(PHOTO_BUCKET)
  const pending = await db.photoFiles.where('uploaded').equals(0).toArray()
  for (const file of pending) {
    // Removed meanwhile: nothing to upload.
    if (!(await db.photos.get(file.id))) {
      await db.photoFiles.delete(file.id)
      continue
    }
    const { error } = await bucket.upload(photoPath(link.farmId, file.id), file.blob, {
      contentType: 'image/jpeg',
      upsert: true,
    })
    if (error) throw new Error(`Photo upload: ${error.message}`)
    await db.photoFiles.update(file.id, { uploaded: 1 })
  }
}

/**
 * The full-size picture of a gallery photo: from this device, else downloaded from the farm's
 * cloud storage (and kept here). Undefined when it can't be had right now.
 */
export async function photoFile(id: string): Promise<Blob | undefined> {
  const local = await db.photoFiles.get(id)
  if (local) return local.blob
  const link = await getMeta<FarmLink>(LINK_KEY)
  if (!supabase || !link || !navigator.onLine) return undefined
  const { data, error } = await supabase.storage.from(PHOTO_BUCKET).download(photoPath(link.farmId, id))
  if (error || !data) return undefined
  if (await db.photos.get(id)) await db.photoFiles.put({ id, blob: data, uploaded: 1 })
  return data
}

async function push(link: FarmLink): Promise<void> {
  const client = supabase!
  await pushPhotoFiles(link)
  for (const name of tablesFor(link)) {
    const table = db.table<LocalRow, string>(name)
    const dirty = await table.where('dirty').equals(1).toArray()
    for (let i = 0; i < dirty.length; i += PAGE) {
      const chunk = dirty.slice(i, i + PAGE)
      const payload = chunk.map((r) => {
        const { dirty: _d, updatedAt, ...data } = r
        return { tbl: name, id: r.id, data, updated_at: updatedAt ?? 0, deleted: false }
      })
      await pushRows(link, payload)
      // Mark uploaded, unless the record changed again while uploading.
      await db.transaction('rw', table, async (tx) => {
        markFromSync(tx)
        for (const r of chunk) {
          const cur = await table.get(r.id)
          if (cur && cur.updatedAt === r.updatedAt) await table.update(r.id, { dirty: 0 })
        }
      })
    }
  }

  const allowed = new Set<string>(tablesFor(link))
  const tombs = (await db.tombstones.toArray()).filter((t) => allowed.has(t.tbl))
  for (let i = 0; i < tombs.length; i += PAGE) {
    const chunk = tombs.slice(i, i + PAGE)
    // Only owners may remove photo files (the server ignores a helper's removal anyway).
    const photos =
      link.role === 'helper' ? [] : chunk.filter((t) => t.tbl === 'photos').map((t) => photoPath(link.farmId, t.id))
    if (photos.length) {
      const { error } = await client.storage.from(PHOTO_BUCKET).remove(photos)
      if (error) throw new Error(`Photo removal: ${error.message}`)
    }
    const payload = chunk.map((t) => ({
      tbl: t.tbl,
      id: t.id,
      data: {},
      updated_at: t.deletedAt,
      deleted: true,
    }))
    await pushRows(link, payload)
    await db.tombstones.bulkDelete(chunk.map((t) => [t.tbl, t.id] as [string, string]))
  }
}

/** Saves changes in the cloud. The server checks each one (and puts prices back for helpers). */
async function pushRows(link: FarmLink, rows: Omit<CloudRow, 'seq'>[]): Promise<void> {
  const { error } = await supabase!.rpc('push_records', { p_farm: link.farmId, p_rows: rows })
  if (error) throw new Error(error.message)
}

async function pull(link: FarmLink): Promise<void> {
  const client = supabase!
  if ((await getMeta<number>(PULL_FORMAT_KEY)) !== PULL_FORMAT) {
    await setMeta(CURSOR_KEY, 0)
    await setMeta(PULL_FORMAT_KEY, PULL_FORMAT)
  }
  let cursor = (await getMeta<number>(CURSOR_KEY)) ?? 0
  for (;;) {
    // What this person may see; for helpers, without prices.
    const { data, error } = await client.rpc('pull_records', { p_farm: link.farmId, p_after: cursor, p_limit: PAGE })
    if (error) throw new Error(error.message)
    const rows = (data ?? []) as CloudRow[]
    if (rows.length === 0) return

    cursor = rows[rows.length - 1].seq
    await applyRemoteRows(rows, cursor)
    if (rows.length < PAGE) return
  }
}

/** Writes rows from the cloud into the local database. Exported for testing. */
export async function applyRemoteRows(rows: CloudRow[], cursor?: number): Promise<void> {
  const known = new Set<string>(SYNCED_TABLES)
  const tables = [...SYNCED_TABLES.map((t) => db.table(t)), db.tombstones, db.meta, db.photoFiles]
  await db.transaction('rw', tables, async (tx) => {
    markFromSync(tx)
    for (const r of rows) {
      if (!known.has(r.tbl)) continue
      const table = db.table<LocalRow, string>(r.tbl)
      const local = await table.get(r.id)
      // A newer change made here wins; it uploads on the next push.
      if (local?.dirty && (local.updatedAt ?? 0) > r.updated_at) continue
      const tomb = await db.tombstones.get([r.tbl, r.id])
      if (tomb && tomb.deletedAt > r.updated_at) continue
      if (tomb) await db.tombstones.delete([r.tbl, r.id])
      if (r.deleted) {
        await table.delete(r.id)
        if (r.tbl === 'photos') await db.photoFiles.delete(r.id)
      } else await table.put({ ...r.data, id: r.id, updatedAt: r.updated_at, dirty: 0 })
    }
    if (cursor !== undefined) await db.meta.put({ key: CURSOR_KEY, value: cursor })
  })
}

async function countPending(link?: FarmLink): Promise<number> {
  const tables = link ? tablesFor(link) : SYNCED_TABLES
  let n = (await db.tombstones.count()) + (await db.photoFiles.where('uploaded').equals(0).count())
  for (const t of tables) n += await db.table(t).where('dirty').equals(1).count()
  return n
}

// ---------------- Scheduling ----------------

let running = false
let again = false
let timer: ReturnType<typeof setTimeout> | undefined

/** Runs one push + pull now (or right after the current one). */
export async function syncNow(): Promise<void> {
  if (!supabase) return
  if (running) {
    again = true
    return
  }
  const link = await getMeta<FarmLink>(LINK_KEY)
  setState({ link, lastSync: await getMeta<number>(LAST_SYNC_KEY), pending: await countPending(link) })
  if (!link) return setState({ status: 'idle', message: undefined })

  const { data } = await supabase.auth.getSession()
  if (!data.session) return setState({ status: 'signed-out', message: 'Sign in to sync.' })
  if (data.session.user.id !== link.userId)
    return setState({ status: 'error', message: `This device is linked to ${link.email}. Sign in with that account.` })
  if (!navigator.onLine) return setState({ status: 'offline', message: undefined })

  running = true
  setState({ status: 'syncing', message: undefined })
  try {
    const current = await refreshLink(link)
    if (!current) throw new Error('You no longer have access to this farm. Ask its super admin.')
    await push(current)
    await pull(current)
    const now = Date.now()
    await setMeta(LAST_SYNC_KEY, now)
    setState({ status: 'idle', lastSync: now })
  } catch (e) {
    setState({ status: navigator.onLine ? 'error' : 'offline', message: (e as Error).message })
  } finally {
    running = false
    setState({ pending: await countPending(link) })
    if (again) {
      again = false
      schedule(500)
    }
  }
}

/**
 * Picks up role and farm-name changes made by the super admin. Returns undefined when the person
 * was removed from the farm. A helper who becomes an owner downloads the money records from the start.
 */
async function refreshLink(link: FarmLink): Promise<FarmLink | undefined> {
  const { data, error } = await supabase!.rpc('my_farms')
  if (error) throw new Error(error.message)
  const farm = ((data ?? []) as FarmChoice[]).find((f) => f.farm_id === link.farmId)
  if (!farm) return undefined
  if (farm.role === link.role && farm.name === link.farmName) return link
  const next: FarmLink = { ...link, role: farm.role, farmName: farm.name }
  await setMeta(LINK_KEY, next)
  // Either way round, download everything again: an owner gets the money records and prices,
  // a new helper's copy loses them.
  if ((link.role === 'helper') !== (next.role === 'helper')) await setMeta(CURSOR_KEY, 0)
  if (next.role === 'helper' && link.role !== 'helper') {
    await db.transaction('rw', OWNER_ONLY_TABLES.map((t) => db.table(t)), async (tx) => {
      markFromSync(tx)
      for (const t of OWNER_ONLY_TABLES) await db.table(t).clear()
    })
  }
  setState({ link: next })
  return next
}

function schedule(ms: number) {
  clearTimeout(timer)
  timer = setTimeout(() => void syncNow(), ms)
}

let started = false
/** Called once at app start. Syncs on start, after local changes, when back online, and every minute. */
export function startSync(): void {
  if (started || !supabase) return
  started = true
  onLocalChange(() => {
    void countPending(state.link).then((pending) => setState({ pending }))
    schedule(3000)
  })
  window.addEventListener('online', () => schedule(0))
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') schedule(0)
  })
  setInterval(() => {
    if (document.visibilityState === 'visible') void syncNow()
  }, 60_000)
  supabase.auth.onAuthStateChange((event) => {
    if (event === 'SIGNED_IN' || event === 'SIGNED_OUT') schedule(0)
  })
  schedule(0)
}

// ---------------- Account and farm actions (used by the Cloud screen) ----------------

export interface FarmChoice {
  farm_id: string
  name: string
  role: Role
}

/** Joins any farms that invited this email, then lists the user's farms. */
export async function myFarms(): Promise<FarmChoice[]> {
  const client = supabase!
  const accepted = await client.rpc('accept_invites')
  if (accepted.error) throw new Error(accepted.error.message)
  const { data, error } = await client.rpc('my_farms')
  if (error) throw new Error(error.message)
  return (data ?? []) as FarmChoice[]
}

async function linkDevice(session: Session, farm: FarmChoice): Promise<void> {
  await setMeta(LINK_KEY, {
    farmId: farm.farm_id,
    farmName: farm.name,
    role: farm.role,
    userId: session.user.id,
    email: session.user.email ?? '',
  } satisfies FarmLink)
  await setMeta(CURSOR_KEY, 0)
}

/** First device: creates the farm and uploads everything on this device. */
export async function createFarmAndUpload(session: Session, name: string): Promise<void> {
  const { data, error } = await supabase!.rpc('create_farm', { p_name: name })
  if (error) throw new Error(error.message)
  await linkDevice(session, { farm_id: data as string, name, role: 'super_admin' })
  await syncNow()
}

/** Records each farm holds in the cloud (that this person may see), so an empty farm is easy to spot. */
export async function farmRecordCounts(farmIds: string[]): Promise<Map<string, number>> {
  const counts = await Promise.all(
    farmIds.map(async (id) => {
      const { count, error } = await supabase!
        .from('records')
        .select('id', { count: 'exact', head: true })
        .eq('farm_id', id)
        .eq('deleted', false)
      if (error) throw new Error(error.message)
      return [id, count ?? 0] as const
    }),
  )
  return new Map(counts)
}

/** Number of records on this device (shown before replacing them). */
export async function localRecordCount(): Promise<number> {
  let n = 0
  for (const t of SYNCED_TABLES) n += await db.table(t).count()
  return n
}

/** Another device, a helper, or switching farms: replaces this device's data with the farm's. */
export async function joinFarmAndDownload(session: Session, farm: FarmChoice): Promise<void> {
  // Let a sync of the previous farm finish first, so it can't write that farm's rows after the clear.
  while (running) await new Promise((r) => setTimeout(r, 100))
  await db.transaction('rw', [...SYNCED_TABLES.map((t) => db.table(t)), db.tombstones, db.photoFiles], async (tx) => {
    markFromSync(tx)
    for (const t of SYNCED_TABLES) await db.table(t).clear()
    await db.tombstones.clear()
    await db.photoFiles.clear()
  })
  await linkDevice(session, farm)
  await syncNow()
}

/** Unlinks this device and signs out. Local data stays and will upload again if linked to a new farm. */
export async function disconnectDevice(): Promise<void> {
  await db.transaction('rw', [...SYNCED_TABLES.map((t) => db.table(t)), db.meta, db.photoFiles], async (tx) => {
    markFromSync(tx)
    for (const t of SYNCED_TABLES) await db.table(t).toCollection().modify({ dirty: 1 })
    // Pictures only this device has go up to the next farm; the others can't be fetched any more.
    await db.photoFiles.toCollection().modify({ uploaded: 0 })
    await db.meta.bulkDelete([LINK_KEY, CURSOR_KEY, LAST_SYNC_KEY])
  })
  await supabase?.auth.signOut()
  setState({ link: undefined, lastSync: undefined, status: 'idle', message: undefined, pending: await countPending() })
}
