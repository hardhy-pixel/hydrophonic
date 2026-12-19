# Leafy Grow (LeafLog)

A phone web app (PWA) for running a small hydroponic lettuce farm: batches, reservoirs (pH / EC / water temperature), tasks, and later harvests, orders and payments.

The full product requirements (PRD) live in the Claude doc "Lettuce farm management app — PRD".

## What works now

| PRD | Feature |
| --- | --- |
| FR-1 | Setup: varieties (days to transplant / harvest), reservoirs (target pH and EC, change interval), growing systems (plant sites, reservoir) |
| FR-2 | Batches: sow, transplant into a system (checks free plant sites), start harvesting, finish, mark failed, adjust harvest date, observations |
| FR-4 | Harvest logging on a batch: grade A / B / rejected (with reason), multiple cuts, "last cut" finishes the batch, yield %, undo (cuts made by delivering an order are undone with "Undo delivery" on the order) |
| FR-5 | Ready: no stock is kept. Plants left in the system per variety and batch: ready now, this week, later. **Sell now** on Ready: quick sale to a walk-in buyer, saved as a delivered (and paid) order for "Walk-in customers" |
| FR-6 | Customers: restaurant / hotel / household, phone, address, notes, archive; balance owed or credit |
| FR-7 | Orders: multi-line orders (variety, grade, heads, price), delivery or pickup, delivery fee; quick household order with a new customer inline; confirmed → packed → delivered, or cancelled; delivering cuts the heads from ready batches and logs the harvest (all or nothing); standing weekly orders created 7 days ahead; next-7-days orders vs plants ready in the system |
| FR-8 | Payments: cash / transfer / other, applied to the oldest delivered orders first; paid / part paid / unpaid per order; unpaid list; WhatsApp reminder link |
| FR-9 | Expenses: amount, category (seeds, nutrients, media, electricity, water, packaging, transport, labour, equipment, other), date, note; month view with totals per category; "Again" to repeat a regular bill |
| FR-11 | Monthly report: profit, sales (delivered orders), expenses, cash received; heads sold, average price, cost and margin per head; sales by customer type, top customers; expenses by category; harvested, rejected and spoiled heads; last 6 months table; CSV download |
| FR-3 (part) | Tasks on the Today screen: manual tasks, plus automatic "recheck" tasks from out-of-range readings |
| FR-10 (part) | Today screen: reservoir alerts, orders due today and tomorrow, unpaid total, open tasks, what is ready to harvest, transplants and harvests due in the next 7 days |
| FR-12 | Nutrient log: pH / EC / water °C readings, out-of-range alerts, missing-reading flag after the reading time (Setup → Farm settings, default 10:00), reservoir actions, 30-day charts |
| Gallery | Farm photos, newest first, grouped by day, optional description. Shrunk on the phone (1600 px); a small preview syncs in the record, the full photo in the private `photos` storage bucket (`<farm id>/<photo id>.jpg`), readable only by that farm's members |
| Sync + access | Supabase account, farm in the cloud, several devices, roles (super admin / owner / helper) by email invite, your name in the top bar; WhatsApp numbers for the team and a "WhatsApp tasks" button that opens WhatsApp with today's tasks and deliveries filled in; helpers never see payments, expenses or reports (enforced by the database) |

The tank reading time is a farm setting (Setup → Farm settings), synced to every device; only owners can change it. Shelf life no longer applies: lettuce is sold straight from the system.

## Data and sync

The app always reads and writes the database **on the device** (IndexedDB via Dexie), so it works with no signal. When a device is linked to a farm (Setup → Cloud sync and access), changes upload a few seconds after they're made, and other devices' changes download on start, every minute, and when the connection comes back.

- Every record has a random UUID, `updatedAt` and a `dirty` flag, set by hooks in `db.ts`. Deletes are queued as tombstones.
- Cloud: one `records` table (farm, table, id, JSON, `updated_at`, `deleted`, `seq`). Devices pull `seq > last seen`. When two devices change the same record, the newer change wins, on the server (trigger) and on the device.
- Row level security: members see only their farm; helpers can't read or write `payments` or `expenses`; only the super admin (whoever created the farm, or anyone they promote) invites, removes or changes people's roles; owners see everything else.
- Standing orders have a fixed id (customer + date), so two devices creating next week's order make one order, not two.
- Each cut from a batch is its own harvest record, so two people delivering orders offline from the same batch don't overwrite each other.
- Upgrading from the first version: on first start the old `leaflog` database is copied into `leaflog-sync` with new ids; the old database is left untouched as a backup.

### Cloud setup

1. Copy `.env.example` to `.env.local` and fill in the Supabase URL and publishable key (Project Settings → API). Without them the app runs local-only.
2. Apply `supabase/migrations/*.sql` to the project (already done for the "hydro" project).
3. In Supabase → Authentication → URL Configuration, set the Site URL to where the app runs (e.g. `http://localhost:5173` while developing) so the confirmation email link lands back in the app.

## Run it

Needs Node.js 20+.

```powershell
npm install
npm run dev
```

Open http://localhost:5173. On a phone on the same Wi-Fi, run `npm run dev -- --host` and open the address it prints.

```powershell
npm run build   # production build into dist/ (includes the offline service worker)
npm run lint
```

## Online

Every push to `main` builds the app and publishes it to GitHub Pages at https://hardhy-pixel.github.io/hydrophonic/ (`.github/workflows/deploy.yml`; it can also be run by hand from the Actions tab). One-time setup: repo Settings → Pages → Source: **GitHub Actions**, and in Supabase → Authentication → URL Configuration add the Pages address as the Site URL / a Redirect URL.

## Code map

- `src/db.ts`: database tables and types, UUIDs, sync bookkeeping hooks
- `src/migrate.ts`: one-time copy from the first database (number ids) to the new one
- `src/sync.ts`: push / pull with Supabase, sync status, sign-in and farm actions, gallery photo upload / download
- `src/photos.ts`: shrinking, adding and removing gallery photos
- `src/pages/Cloud.tsx`: sign in, create or join a farm, invite and remove people
- `supabase/migrations/`: the cloud database (tables, trigger, security rules)
- `src/logic.ts`: dates, expected transplant/harvest, free plant sites, reading checks, `logReading`
- `src/harvest.ts`: plants left per batch, what is ready, `logHarvest`, `undoHarvest`, `harvestForOrder` (ready batches first), `unharvestOrder` (used by `undoDelivery`)
- `src/orders.ts`: order totals, `deliverOrder`, `ensureStandingOrders`, payment allocation (`account`), `supplyCheck`, WhatsApp link
- `src/report.ts`: `monthReports` (all monthly figures), `monthCsv`
- `src/ErrorBoundary.tsx`: a crash in one screen shows a reload message instead of a blank app
- `src/ItemsEditor.tsx` + `src/itemDrafts.ts`: the order-line editor shared by orders and standing orders
- `src/hooks.ts`: `useNow` (minute clock), stage badge colours
- `src/pages/`: Today (`Home`), Batches, BatchDetail, Reservoirs, ReservoirDetail, Ready, Setup
