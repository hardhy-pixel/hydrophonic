import { useLiveQuery } from 'dexie-react-hooks'
import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { db, type Grade, type Order, type OrderItem, type PayMethod } from './db'
import type { ReadyLine } from './harvest'
import { parseNum } from './logic'
import { money, orderHeads, orderTotal, quickSale } from './orders'
import { headsForKg, orderQtyText, unitPrice, type SaleUnit } from './pricing'
import { useIsHelper } from './sync'
import { ErrorText, Section } from './ui'

type Mode = 'A' | 'B' | 'kg'
const MODES: { value: Mode; label: string }[] = [
  { value: 'A', label: 'Normal' },
  { value: 'B', label: 'Small' },
  { value: 'kg', label: 'Kg' },
]
const gradeOf = (m: Mode): Grade => (m === 'B' ? 'B' : 'A')
const unitOf = (m: Mode): SaleUnit => (m === 'kg' ? 'kg' : 'head')

const PAY: { value: PayMethod | ''; label: string }[] = [
  { value: 'cash', label: 'Cash' },
  { value: 'transfer', label: 'Transfer' },
  { value: '', label: 'Not paid yet' },
]

/**
 * Sell now: for a buyer at the farm or market. Pick how many heads of each variety, take the
 * money, done. Saved as a delivered order (and payment), so the Report and Ready counts include it.
 */
export function QuickSale({ lines, today }: { lines: ReadyLine[]; today: string }) {
  const helper = useIsHelper()
  const [qty, setQty] = useState<Record<string, string>>({})
  const [price, setPrice] = useState<Record<string, string>>({})
  const [mode, setMode] = useState<Record<string, Mode>>({})
  const [buyer, setBuyer] = useState('')
  const [paid, setPaid] = useState<PayMethod | ''>('cash')
  const [error, setError] = useState('')
  const [done, setDone] = useState<Order | null>(null)
  const [busy, setBusy] = useState(false)
  const soldToday = useLiveQuery(
    () => db.orders.where('deliveryDate').equals(today).filter((o) => !!o.quickSale && o.status === 'delivered').toArray(),
    [today],
  )

  const sellable = lines.filter((l) => l.readyNow + l.thisWeek + l.later > 0)
  const rows = sellable.map((l) => {
    const id = l.variety.id!
    const m = mode[id] ?? 'A'
    const q = parseNum(qty[id] ?? '') ?? 0
    const base = unitPrice(l.variety, gradeOf(m), unitOf(m))
    const p = parseNum(price[id] ?? '') ?? base
    const cut = m === 'kg' ? (q > 0 ? headsForKg(l.variety, 'A', q) : 0) : q
    return { line: l, id, m, q, p, base, cut }
  })
  const heads = rows.filter((r) => r.m !== 'kg').reduce((s, r) => s + r.q, 0)
  const kgs = Math.round(rows.filter((r) => r.m === 'kg').reduce((s, r) => s + r.q, 0) * 100) / 100
  const total = rows.reduce((s, r) => s + r.q * r.p, 0)
  const anything = heads > 0 || kgs > 0
  const what = [heads > 0 && `${heads} head${heads === 1 ? '' : 's'}`, kgs > 0 && `${kgs} kg`].filter(Boolean).join(', ')

  async function sell(e: FormEvent) {
    e.preventDefault()
    setError('')
    if (rows.some((r) => r.q < 0 || (r.m !== 'kg' && !Number.isInteger(r.q)))) return setError('Heads must be whole numbers.')
    if (rows.some((r) => r.p < 0)) return setError('Price can’t be negative.')
    if (!anything) return setError('Enter how many heads (or kg) you are selling.')
    setBusy(true)
    try {
      const order = await quickSale(
        {
          items: rows
            .filter((r) => r.q > 0)
            .map(
              (r): OrderItem =>
                r.m === 'kg'
                  ? { varietyId: r.id, grade: 'A', unit: 'kg', qty: Math.round(r.q * 100) / 100, price: r.p, heads: r.cut }
                  : { varietyId: r.id, grade: gradeOf(r.m), qty: r.q, price: r.p },
            ),
          buyer,
          paid: helper ? undefined : paid || undefined,
        },
        (id) => lines.find((l) => l.variety.id === id)?.variety.name ?? '?',
      )
      setDone(order)
      setQty({})
      setPrice({})
      setBuyer('')
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  if (sellable.length === 0) return null
  const soldHeads = (soldToday ?? []).reduce((s, o) => s + orderHeads(o), 0)
  const soldMoney = (soldToday ?? []).reduce((s, o) => s + orderTotal(o), 0)

  return (
    <Section title="Sell now">
      <form className="card form quick-sale" onSubmit={sell}>
        <p className="note">For a buyer here now. The heads are cut from ready batches first.</p>
        <div className="qs-rows">
          {rows.map(({ line, id, m, q, base, cut }) => {
            const step = m === 'kg' ? 0.5 : 1
            return (
            <div key={id} className="qs-row">
              <span className="qs-name">
                <strong>{line.variety.name}</strong>
                <small>
                  {line.readyNow} ready now
                  {m === 'kg' && q > 0 && ` · about ${cut} heads`}
                </small>
              </span>
              <span className="qs-mode" role="radiogroup" aria-label={`Sell ${line.variety.name} as`}>
                {MODES.map((x) => (
                  <button
                    key={x.value}
                    type="button"
                    role="radio"
                    aria-checked={m === x.value}
                    className={m === x.value ? 'chosen' : ''}
                    onClick={() => {
                      setMode({ ...mode, [id]: x.value })
                      setPrice(Object.fromEntries(Object.entries(price).filter(([k]) => k !== id)))
                      if (x.value !== 'kg' && !Number.isInteger(q)) setQty({ ...qty, [id]: String(Math.round(q)) })
                    }}
                  >
                    {x.label}
                  </button>
                ))}
              </span>
              <label className="qs-field">
                <span>{m === 'kg' ? 'Kg' : 'Heads'}</span>
                <span className="stepper">
                  <button
                    type="button"
                    aria-label={`One less ${line.variety.name}`}
                    onClick={() => setQty({ ...qty, [id]: String(Math.max(0, q - step)) })}
                  >
                    −
                  </button>
                  <input
                    inputMode={m === 'kg' ? 'decimal' : 'numeric'}
                    value={qty[id] ?? ''}
                    placeholder="0"
                    onChange={(e) => setQty({ ...qty, [id]: e.target.value })}
                  />
                  <button
                    type="button"
                    aria-label={`One more ${line.variety.name}`}
                    onClick={() => setQty({ ...qty, [id]: String(q + step) })}
                  >
                    +
                  </button>
                </span>
              </label>
              <label className="qs-field qs-price">
                <span>{m === 'kg' ? 'Price per kg (MVR)' : 'Price each (MVR)'}</span>
                <input
                  inputMode="decimal"
                  value={price[id] ?? String(base)}
                  onChange={(e) => setPrice({ ...price, [id]: e.target.value })}
                />
              </label>
            </div>
            )
          })}
        </div>

        <label className="field">
          <span className="field-label">Buyer (optional)</span>
          <input value={buyer} onChange={(e) => setBuyer(e.target.value)} placeholder="Name or phone" />
        </label>

        {!helper ? (
          <div className="pay-choice" role="radiogroup" aria-label="Payment">
            {PAY.map((p) => (
              <button
                key={p.label}
                type="button"
                role="radio"
                aria-checked={paid === p.value}
                className={paid === p.value ? 'chosen' : ''}
                onClick={() => setPaid(p.value)}
              >
                {p.label}
              </button>
            ))}
          </div>
        ) : (
          <p className="note">The farm owner records the money.</p>
        )}

        <ErrorText>{error}</ErrorText>
        {done && (
          <p className="ok-text" role="status">
            Sold {orderQtyText(done.items)} for {money(orderTotal(done))}
            {!helper && (paid ? ` (${paid})` : ' (not paid yet)')}.{' '}
            <Link to={`/orders/${done.id}`}>Order #{done.no}</Link>
          </p>
        )}
        <div className="buttons">
          <button type="submit" className="primary" disabled={busy || !anything}>
            {anything ? `Sell ${what} · ${money(total)}` : 'Sell'}
          </button>
        </div>
      </form>

      {soldToday && soldToday.length > 0 && (
        <>
          <h3 className="qs-today">
            Sold today: {soldHeads} heads · {money(soldMoney)}
          </h3>
          <ul className="list">
            {[...soldToday]
              .sort((a, b) => (b.deliveredAt ?? '').localeCompare(a.deliveredAt ?? ''))
              .map((o) => (
                <li key={o.id}>
                  <Link className="row" to={`/orders/${o.id}`}>
                    <span>
                      <strong>
                        #{o.no} · {orderQtyText(o.items)} · {money(orderTotal(o))}
                      </strong>
                      <small>
                        {new Date(o.deliveredAt ?? o.createdAt).toLocaleTimeString(undefined, {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                        {o.notes && o.notes !== 'Quick sale' && ` · ${o.notes.replace('Quick sale · ', '')}`}
                      </small>
                    </span>
                  </Link>
                </li>
              ))}
          </ul>
        </>
      )}
    </Section>
  )
}
