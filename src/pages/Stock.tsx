import { useLiveQuery } from 'dexie-react-hooks'
import { useState, type FormEvent } from 'react'
import { db, type Grade, type StockOutReason } from '../db'
import { useNow } from '../hooks'
import { daysBetween, formatDate, formatDateTime, parseNum, toISODate } from '../logic'
import { discardLot, isAged, removeStock, SHELF_LIFE_DAYS, stockLines, type StockLine } from '../stock'
import { Badge, Empty, ErrorText, Field, Section } from '../ui'

const REASONS: { value: StockOutReason; label: string }[] = [
  { value: 'spoiled', label: 'Spoiled' },
  { value: 'used', label: 'Used / given away' },
  { value: 'counted', label: 'Count correction' },
  { value: 'sold', label: 'Sold (until orders are built)' },
]

export function Stock() {
  const today = toISODate(useNow())
  const lines = useLiveQuery(() => stockLines(today), [today])
  const varieties = useLiveQuery(() => db.varieties.toArray(), [])
  const moves = useLiveQuery(() => db.stockMoves.orderBy('date').reverse().limit(15).toArray(), [])
  const [removing, setRemoving] = useState(false)
  if (!lines || !varieties || !moves) return null

  const name = (id: string) => varieties.find((v) => v.id === id)?.name ?? '?'
  const total = lines.reduce((s, l) => s + l.onHand, 0)

  return (
    <div className="page">
      <div className="section-head">
        <h1>Stock</h1>
        {!removing && total > 0 && <button onClick={() => setRemoving(true)}>Remove heads</button>}
      </div>
      <p className="lead">
        {total} heads on hand. Heads older than {SHELF_LIFE_DAYS} days since harvest are flagged.
      </p>
      {removing && <RemoveForm lines={lines} name={name} onDone={() => setRemoving(false)} />}
      {lines.length === 0 && <Empty>No lettuce in stock. Log a harvest on a batch to add heads.</Empty>}

      {lines.map((line) => (
        <Section
          key={`${line.varietyId}-${line.grade}`}
          title={`${name(line.varietyId)} · grade ${line.grade}`}
          action={
            <span>
              <strong>{line.onHand}</strong> heads {line.aged > 0 && <Badge tone="warn">{line.aged} old</Badge>}
            </span>
          }
        >
          <ul className="list">
            {line.lots.map((lot) => {
              const age = daysBetween(lot.harvestDate, today)
              const aged = isAged(lot, today)
              return (
                <li key={lot.id} className={`row static ${aged ? 'alert-warn' : ''}`}>
                  <span>
                    <strong>{lot.qtyLeft} heads</strong>
                    <small>
                      Harvested {formatDate(lot.harvestDate)} · {age === 0 ? 'today' : `${age} days old`}
                    </small>
                  </span>
                  {aged && (
                    <button className="quiet push-right" onClick={() => discardLot(lot)}>
                      Discard
                    </button>
                  )}
                </li>
              )
            })}
          </ul>
        </Section>
      ))}

      {moves.length > 0 && (
        <Section title="Recently removed">
          <ul className="list">
            {moves.map((m) => (
              <li key={m.id} className="row static">
                <span>
                  <strong>
                    {m.qty} × {name(m.varietyId)} {m.grade}
                  </strong>
                  <small>
                    {REASONS.find((r) => r.value === m.reason)?.label} · {formatDateTime(m.date)}
                    {m.note && ` · ${m.note}`}
                  </small>
                </span>
              </li>
            ))}
          </ul>
        </Section>
      )}
    </div>
  )
}

function RemoveForm({ lines, name, onDone }: { lines: StockLine[]; name: (id: string) => string; onDone: () => void }) {
  const [key, setKey] = useState(`${lines[0].varietyId}-${lines[0].grade}`)
  const [qty, setQty] = useState('')
  const [reason, setReason] = useState<StockOutReason>('spoiled')
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const line = lines.find((l) => `${l.varietyId}-${l.grade}` === key) ?? lines[0]

  async function save(e: FormEvent) {
    e.preventDefault()
    const n = parseNum(qty)
    if (n === undefined || n <= 0 || !Number.isInteger(n)) return setError('Enter a whole number of heads.')
    if (n > line.onHand) return setError(`Only ${line.onHand} heads in stock.`)
    try {
      await removeStock(line.varietyId, line.grade as Grade, n, reason, note.trim() || undefined)
      onDone()
    } catch (err) {
      setError((err as Error).message)
    }
  }

  return (
    <form className="card form" onSubmit={save}>
      <Field label="Lettuce">
        <select value={key} onChange={(e) => setKey(e.target.value)}>
          {lines.map((l) => (
            <option key={`${l.varietyId}-${l.grade}`} value={`${l.varietyId}-${l.grade}`}>
              {name(l.varietyId)} grade {l.grade} ({l.onHand} on hand)
            </option>
          ))}
        </select>
      </Field>
      <div className="grid2">
        <Field label="Heads">
          <input inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value)} autoFocus />
        </Field>
        <Field label="Reason">
          <select value={reason} onChange={(e) => setReason(e.target.value as StockOutReason)}>
            {REASONS.map((r) => (
              <option key={r.value} value={r.value}>
                {r.label}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <Field label="Note" hint="Optional">
        <input value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
      <p className="note">Oldest heads are taken first.</p>
      <ErrorText>{error}</ErrorText>
      <div className="buttons">
        <button type="submit" className="primary">
          Remove
        </button>
        <button type="button" onClick={onDone}>
          Cancel
        </button>
      </div>
    </form>
  )
}
