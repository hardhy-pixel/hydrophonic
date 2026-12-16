import { useLiveQuery } from 'dexie-react-hooks'
import { useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useNow } from '../hooks'
import { db, type ActionType, type Reading, type Reservoir } from '../db'
import { formatDateTime, logReading, MAX_WATER_TEMP_C, parseNum, readingIssues } from '../logic'
import { Badge, Empty, ErrorText, Field, Section } from '../ui'

const ACTIONS: { value: ActionType; label: string }[] = [
  { value: 'topup', label: 'Top-up (water)' },
  { value: 'nutrient', label: 'Nutrient added' },
  { value: 'ph', label: 'pH up/down added' },
  { value: 'change', label: 'Full change' },
]

export function ReservoirDetail() {
  const id = Number(useParams().id)
  const reservoir = useLiveQuery(() => db.reservoirs.get(id), [id])
  const readings = useLiveQuery(() => db.readings.where('reservoirId').equals(id).sortBy('at'), [id])
  const actions = useLiveQuery(
    () => db.reservoirActions.where('reservoirId').equals(id).reverse().sortBy('at'),
    [id],
  )
  const now = useNow()
  if (!reservoir || !readings || !actions) return null

  const since = now.getTime() - 30 * 864e5
  const last30 = readings.filter((r) => Date.parse(r.at) >= since)

  return (
    <div className="page">
      <p>
        <Link to="/reservoirs">← Reservoirs</Link>
      </p>
      <h1>{reservoir.name}</h1>
      <p className="lead">
        {reservoir.volumeL} L · target pH {reservoir.phMin}–{reservoir.phMax} · EC {reservoir.ecMin}–{reservoir.ecMax}{' '}
        mS/cm · water ≤ {MAX_WATER_TEMP_C} °C
      </p>

      <ReadingForm reservoir={reservoir} />

      <Section title="Last 30 days">
        {last30.length < 2 ? (
          <Empty>Charts appear after two readings.</Empty>
        ) : (
          <>
            <MiniChart label="pH" readings={last30} pick={(r) => r.ph} min={reservoir.phMin} max={reservoir.phMax} />
            <MiniChart label="EC (mS/cm)" readings={last30} pick={(r) => r.ec} min={reservoir.ecMin} max={reservoir.ecMax} />
            <MiniChart label="Water °C" readings={last30} pick={(r) => r.tempC} max={MAX_WATER_TEMP_C} />
          </>
        )}
        <ul className="list">
          {[...last30].reverse().map((r) => {
            const issues = readingIssues(r, reservoir)
            return (
              <li key={r.id} className="row static">
                <span>
                  <strong>{formatDateTime(r.at)}</strong>{' '}
                  {issues.length ? <Badge tone="bad">{issues.join(', ')}</Badge> : <Badge tone="ok">ok</Badge>}
                  <small>
                    {[r.ph !== undefined && `pH ${r.ph}`, r.ec !== undefined && `EC ${r.ec}`, r.tempC !== undefined && `${r.tempC} °C`]
                      .filter(Boolean)
                      .join(' · ')}
                  </small>
                </span>
              </li>
            )
          })}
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

function ReadingForm({ reservoir }: { reservoir: Reservoir }) {
  const [ph, setPh] = useState('')
  const [ec, setEc] = useState('')
  const [temp, setTemp] = useState('')
  const [error, setError] = useState('')
  const [result, setResult] = useState<{ issues: string[] } | null>(null)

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
    const issues = await logReading({ reservoirId: reservoir.id!, at: new Date().toISOString(), ...values })
    setResult({ issues })
    setPh('')
    setEc('')
    setTemp('')
    setError('')
  }

  return (
    <form className="card form" onSubmit={save}>
      <h2>Log a reading</h2>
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
            Saved. Out of range: {result.issues.join(', ')}. A recheck task was added for 2 hours from now.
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

function ActionForm({ reservoirId }: { reservoirId: number }) {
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

/** Small line chart with the target range shaded. */
function MiniChart({
  label,
  readings,
  pick,
  min,
  max,
}: {
  label: string
  readings: Reading[]
  pick: (r: Reading) => number | undefined
  min?: number
  max?: number
}) {
  const pts = readings.flatMap((r) => {
    const v = pick(r)
    return v === undefined ? [] : [{ t: Date.parse(r.at), v }]
  })
  if (pts.length < 2) return null
  const W = 320,
    H = 90,
    pad = 6
  const vals = pts.map((p) => p.v).concat([min, max].filter((x): x is number => x !== undefined))
  let lo = Math.min(...vals),
    hi = Math.max(...vals)
  if (hi === lo) {
    hi += 1
    lo -= 1
  }
  const t0 = pts[0].t,
    t1 = pts.at(-1)!.t
  const x = (t: number) => pad + ((t - t0) / Math.max(t1 - t0, 1)) * (W - 2 * pad)
  const y = (v: number) => H - pad - ((v - lo) / (hi - lo)) * (H - 2 * pad)
  const bandTop = y(max ?? hi),
    bandBottom = y(min ?? lo)
  return (
    <figure className="chart">
      <figcaption>
        {label}: latest {pts.at(-1)!.v}
      </figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${label} over the last 30 days`}>
        <rect x={pad} y={bandTop} width={W - 2 * pad} height={Math.max(bandBottom - bandTop, 1)} className="chart-band" />
        <polyline points={pts.map((p) => `${x(p.t)},${y(p.v)}`).join(' ')} className="chart-line" />
        {pts.map((p) => {
          const out = (min !== undefined && p.v < min) || (max !== undefined && p.v > max)
          return <circle key={p.t} cx={x(p.t)} cy={y(p.v)} r={3} className={out ? 'chart-dot bad' : 'chart-dot'} />
        })}
      </svg>
    </figure>
  )
}
