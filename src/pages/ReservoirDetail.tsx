import { useLiveQuery } from 'dexie-react-hooks'
import { useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useNow } from '../hooks'
import { db, type ActionType, type ReadingKind, type Reservoir } from '../db'
import {
  formatDateTime,
  logReading,
  maxWaterTemp,
  nextReadingKind,
  parseNum,
  READING_KIND_LABEL,
  readingIssues,
  toISODate,
  todaysRound,
  withKinds,
  type KindedReading,
} from '../logic'
import { KindMark, TodayRound, TrendChart } from '../TankReadings'
import { Badge, Empty, ErrorText, Field, Section } from '../ui'

const ACTIONS: { value: ActionType; label: string }[] = [
  { value: 'topup', label: 'Top-up (water)' },
  { value: 'nutrient', label: 'Nutrient added' },
  { value: 'ph', label: 'pH up/down added' },
  { value: 'change', label: 'Full change' },
]

export function ReservoirDetail() {
  const id = useParams().id!
  const reservoir = useLiveQuery(() => db.reservoirs.get(id), [id])
  const readings = useLiveQuery(() => db.readings.where('reservoirId').equals(id).sortBy('at'), [id])
  const actions = useLiveQuery(
    () => db.reservoirActions.where('reservoirId').equals(id).reverse().sortBy('at'),
    [id],
  )
  const now = useNow()
  if (!reservoir || !readings || !actions) return null

  const today = toISODate(now)
  const since = now.getTime() - 30 * 864e5
  const last30 = withKinds(readings).filter((r) => Date.parse(r.at) >= since)
  const { firstToday, correctedToday } = todaysRound(readings, today)

  return (
    <div className="page">
      <p>
        <Link to="/reservoirs">← Tanks</Link>
      </p>
      <h1>{reservoir.name}</h1>
      <p className="lead">
        {reservoir.volumeL} L · target pH {reservoir.phMin}–{reservoir.phMax} · EC {reservoir.ecMin}–{reservoir.ecMax}{' '}
        mS/cm · water ≤ {maxWaterTemp(reservoir)} °C
      </p>

      <section className="card today-round">
        <h2>Today</h2>
        <TodayRound res={reservoir} first={firstToday} corrected={correctedToday} />
      </section>

      <ReadingForm reservoir={reservoir} suggested={nextReadingKind(readings, reservoir, today)} />

      <Section title="Last 30 days">
        {last30.length < 2 ? (
          <Empty>Graphs appear after two readings.</Empty>
        ) : (
          <>
          <div className="trend-grid">
            <TrendChart label="pH" readings={last30} pick={(r) => r.ph} min={reservoir.phMin} max={reservoir.phMax} />
            <TrendChart
              label="EC (mS/cm)"
              readings={last30}
              pick={(r) => r.ec}
              min={reservoir.ecMin}
              max={reservoir.ecMax}
              digits={2}
            />
            <TrendChart label="Water °C" readings={last30} pick={(r) => r.tempC} max={maxWaterTemp(reservoir)} />
          </div>
          </>
        )}
        <ul className="list">
          {[...last30].reverse().map((r) => (
            <ReadingRow key={r.id} reading={r} reservoir={reservoir} />
          ))}
        </ul>
      </Section>

      <Section title="Reservoir actions">
        <ActionForm reservoirId={id} />
        {actions.length === 0 && <Empty>No top-ups, nutrients or changes logged yet.</Empty>}
        <ul className="list">
          {actions.slice(0, 20).map((a) => (
            <li key={a.id} className="row static">
              <span>
                <strong>{ACTIONS.find((x) => x.value === a.type)?.label}</strong> <small>{formatDateTime(a.at)}</small>
                {(a.product || a.amount) && <small>{[a.product, a.amount].filter(Boolean).join(' · ')}</small>}
              </span>
            </li>
          ))}
        </ul>
      </Section>
    </div>
  )
}

function ReadingForm({ reservoir, suggested }: { reservoir: Reservoir; suggested: ReadingKind }) {
  const [ph, setPh] = useState('')
  const [ec, setEc] = useState('')
  const [temp, setTemp] = useState('')
  const [error, setError] = useState('')
  const [result, setResult] = useState<{ issues: string[]; kind: ReadingKind } | null>(null)
  // Follows the suggestion (after correction once today's reading was out of range) until the
  // user picks one themselves.
  const [chosen, setChosen] = useState<ReadingKind | null>(null)
  const kind = chosen ?? suggested

  async function save(e: FormEvent) {
    e.preventDefault()
    const values = { ph: parseNum(ph), ec: parseNum(ec), tempC: parseNum(temp) }
    if ([ph, ec, temp].some((s, i) => s.trim() !== '' && Object.values(values)[i] === undefined)) {
      return setError('Use numbers only, e.g. 6.1')
    }
    if (values.ph === undefined && values.ec === undefined && values.tempC === undefined) {
      return setError('Enter at least one value.')
    }
    if (values.ph !== undefined && (values.ph < 0 || values.ph > 14)) return setError('pH must be between 0 and 14.')
    if (values.ec !== undefined && (values.ec < 0 || values.ec > 10)) return setError('EC looks wrong; enter it in mS/cm (e.g. 1.2).')
    const issues = await logReading({ reservoirId: reservoir.id!, at: new Date().toISOString(), kind, ...values })
    setResult({ issues, kind })
    setChosen(null)
    setPh('')
    setEc('')
    setTemp('')
    setError('')
  }

  return (
    <form className="card form" onSubmit={save}>
      <h2>Log a reading</h2>
      <div className="kind-choice" role="radiogroup" aria-label="Which reading is this?">
        {(['check', 'corrected'] as const).map((k) => (
          <button
            key={k}
            type="button"
            role="radio"
            aria-checked={kind === k}
            className={kind === k ? `chosen ${k}` : k}
            onClick={() => setChosen(k)}
          >
            <KindMark kind={k} /> {READING_KIND_LABEL[k]}
          </button>
        ))}
      </div>
      <p className="note">
        {kind === 'check'
          ? 'The first reading: what the tank is like before you add anything.'
          : 'Taken after adding solution to bring pH or EC back into range.'}
      </p>
      <div className="grid3">
        <Field label="pH">
          <input inputMode="decimal" value={ph} onChange={(e) => setPh(e.target.value)} placeholder="6.0" />
        </Field>
        <Field label="EC">
          <input inputMode="decimal" value={ec} onChange={(e) => setEc(e.target.value)} placeholder="1.2" />
        </Field>
        <Field label="Water °C">
          <input inputMode="decimal" value={temp} onChange={(e) => setTemp(e.target.value)} placeholder="21" />
        </Field>
      </div>
      <ErrorText>{error}</ErrorText>
      {result &&
        (result.issues.length ? (
          <p className="error" role="status">
            Saved. Out of range: {result.issues.join(', ')}. Add solution to correct it, then log the next reading as{' '}
            <strong>After correction</strong>. A recheck task was added for 2 hours from now.
          </p>
        ) : (
          <p className="ok-text" role="status">
            Saved. All in range; any open recheck task for {reservoir.name} is closed.
          </p>
        ))}
      <div className="buttons">
        <button type="submit" className="primary">
          Save reading
        </button>
      </div>
    </form>
  )
}

function ActionForm({ reservoirId }: { reservoirId: string }) {
  const [type, setType] = useState<ActionType>('topup')
  const [product, setProduct] = useState('')
  const [amount, setAmount] = useState('')
  async function save(e: FormEvent) {
    e.preventDefault()
    await db.reservoirActions.add({
      reservoirId,
      type,
      at: new Date().toISOString(),
      product: product.trim() || undefined,
      amount: amount.trim() || undefined,
    })
    setProduct('')
    setAmount('')
  }
  return (
    <form className="inline-form" onSubmit={save}>
      <select value={type} onChange={(e) => setType(e.target.value as ActionType)} aria-label="Action">
        {ACTIONS.map((a) => (
          <option key={a.value} value={a.value}>
            {a.label}
          </option>
        ))}
      </select>
      <input value={product} onChange={(e) => setProduct(e.target.value)} placeholder="Product" aria-label="Product" />
      <input value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="Amount, e.g. 20 L" aria-label="Amount" />
      <button type="submit">Log</button>
    </form>
  )
}

/** One saved reading, with Remove (asks first) for one entered by mistake. */
function ReadingRow({ reading: r, reservoir }: { reading: KindedReading; reservoir: Reservoir }) {
  const [confirming, setConfirming] = useState(false)
  const issues = readingIssues(r, reservoir)
  return (
    <li className="row static reading-row">
      <span>
        <strong className="reading-kind">
          <KindMark kind={r.kind} /> {READING_KIND_LABEL[r.kind]}
        </strong>{' '}
        <small>{formatDateTime(r.at)}</small>{' '}
        {issues.length ? <Badge tone="bad">{issues.join(', ')}</Badge> : <Badge tone="ok">ok</Badge>}
        <small>
          {[r.ph !== undefined && `pH ${r.ph}`, r.ec !== undefined && `EC ${r.ec}`, r.tempC !== undefined && `${r.tempC} °C`]
            .filter(Boolean)
            .join(' · ')}
        </small>
      </span>
      {!confirming ? (
        <button type="button" className="quiet small" onClick={() => setConfirming(true)}>
          Remove
        </button>
      ) : (
        <span className="confirm-remove">
          <button type="button" className="danger small" onClick={() => db.readings.delete(r.id!)}>
            Yes, remove
          </button>
          <button type="button" className="quiet small" onClick={() => setConfirming(false)}>
            Keep
          </button>
        </span>
      )}
    </li>
  )
}
