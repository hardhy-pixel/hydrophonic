# LeafLog

A phone web app (PWA) for running a small hydroponic lettuce farm: batches, reservoirs (pH / EC / water temperature), tasks, and later harvests, orders and payments.

The full product requirements (PRD) live in the Claude doc "Lettuce farm management app — PRD".

## What works now

| PRD | Feature |
| --- | --- |
| FR-1 | Setup: varieties (days to transplant / harvest), reservoirs (target pH and EC, change interval), growing systems (plant sites, reservoir) |
| FR-2 | Batches: sow, transplant into a system (checks free plant sites), start harvesting, finish, mark failed, adjust harvest date, observations |
| FR-4 | Harvest logging on a batch: grade A / B / rejected (with reason), multiple cuts, "last cut" finishes the batch, yield %, undo while no heads have left stock |
| FR-5 | Stock: heads on hand per variety and grade, lots by harvest date, flagged after 5 days, remove heads (oldest first) with a reason, discard old lots |
| FR-6 | Customers: restaurant / hotel / household, phone, address, notes, archive; balance owed or credit |
| FR-7 | Orders: multi-line orders (variety, grade, heads, price), delivery or pickup, delivery fee; quick household order with a new customer inline; confirmed → packed → delivered, or cancelled; delivering takes heads from stock (all or nothing); standing weekly orders created 7 days ahead; next-7-days orders vs stock and ready batches |
| FR-8 | Payments: cash / transfer / other, applied to the oldest delivered orders first; paid / part paid / unpaid per order; unpaid list; WhatsApp reminder link |
| FR-9 | Expenses: amount, category (seeds, nutrients, media, electricity, water, packaging, transport, labour, equipment, other), date, note; month view with totals per category; "Again" to repeat a regular bill |
| FR-11 | Monthly report: profit, sales (delivered orders), expenses, cash received; heads sold, average price, cost and margin per head; sales by customer type, top customers; expenses by category; harvested, rejected and spoiled heads; last 6 months table; CSV download |
| FR-3 (part) | Tasks on the Today screen: manual tasks, plus automatic "recheck" tasks from out-of-range readings |
| FR-10 (part) | Today screen: reservoir alerts, orders due today and tomorrow, unpaid total, open tasks, stock, transplants and harvests due in the next 7 days |
| FR-12 | Nutrient log: pH / EC / water °C readings, out-of-range alerts, missing-reading flag after 10:00, reservoir actions, 30-day charts |

Not built yet: helper accounts, cloud sync. Shelf life (5 days) and reading time (10:00) are constants in code until a settings screen exists.

## Data

Everything is stored **on the device** (IndexedDB via Dexie), so it works with no signal. There is no cloud backup yet: clearing the browser's site data deletes it. Cloud sync with Supabase is the planned next step.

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

## Code map

- `src/db.ts`: database tables and types
- `src/logic.ts`: dates, expected transplant/harvest, free plant sites, reading checks, `logReading`
- `src/stock.ts`: `logHarvest`, `undoHarvest`, `removeStock` (oldest first), `stockLines`, shelf life
- `src/orders.ts`: order totals, `deliverOrder`, `ensureStandingOrders`, payment allocation (`account`), `supplyCheck`, WhatsApp link
- `src/report.ts`: `monthReports` (all monthly figures), `monthCsv`
- `src/ErrorBoundary.tsx`: a crash in one screen shows a reload message instead of a blank app
- `src/ItemsEditor.tsx` + `src/itemDrafts.ts`: the order-line editor shared by orders and standing orders
- `src/hooks.ts`: `useNow` (minute clock), stage badge colours
- `src/pages/`: Today (`Home`), Batches, BatchDetail, Reservoirs, ReservoirDetail, Stock, Setup
