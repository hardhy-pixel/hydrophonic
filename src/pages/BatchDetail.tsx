import { useLiveQuery } from 'dexie-react-hooks'
import { useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router-dom'
import { batchTaskId, syncBatchTasks } from '../batchTasks'
import { db, type Batch, type GrowSystem, type ObservationType, type Reservoir } from '../db'
import {
  expectedHarvest,
  expectedTransplant,
  formatDate,
  formatDateTime,
  freeSites,
  isClosed,
  parseNum,
  readingIssues,
  stageLabel,
  todayISO,
  toISODate,
} from '../logic'
import { ChangeVariety } from '../ChangeVariety'
import { VarietyPhoto } from '../VarietyPhoto'
import { Badge, Empty, ErrorText, Field, Section } from '../ui'
import { STAGE_TONE, useNow } from '../hooks'
import { logHarvest, plantsIn, plantsLeft, undoHarvest } from '../harvest'

const OBS_TYPES: { value: ObservationType; label: string }[] = [
  { value: 'note', label: 'Note' },
  { value: 'pest', label: 'Pest' },
  { value: 'disease', label: 'Disease' },
  { value: 'tipburn', label: 'Tipburn' },
  { value: 'root', label: 'Root health' },
  { value: 'treatment', label: 'Treatment applied' },
]

export function BatchDetail() {
  const id = useParams().id!
  const batch = useLiveQuery(() => db.batches.get(id), [id])
  const variety = useLiveQuery(async () => (batch ? db.varieties.get(batch.varietyId) : undefined), [batch?.varietyId])
  const systems = useLiveQuery(() => db.systems.toArray(), [])
  const allBatches = useLiveQuery(() => db.batches.toArray(), [])
  const reservoirs = useLiveQuery(() => db.reservoirs.toArray(), [])
  const observations = useLiveQuery(
    () => db.observations.where('batchId').equals(id).reverse().sortBy('date'),
    [id],
  )

  if (batch === undefined && allBatches !== undefined && !allBatches.some((b) => b.id === id)) {
    return (
      <div className="page">
        <Empty>
          Batch not found. <Link to="/batches">Back to batches</Link>
        </Empty>
      </div>
    )
  }
  if (!batch || !variety || !systems || !allBatches || !reservoirs || !observations) return null

  const today = todayISO()
  const label = stageLabel(batch, variety, today)
  const system = systems.find((s) => s.id === batch.systemId)
  const reservoir = reservoirs.find((r) => r.id === system?.reservoirId)

  return (
    <div className="page">
      <p>
        <Link to="/batches">← Batches</Link>
      </p>
      <h1>
        #{batch.no} {variety.name} <Badge tone={STAGE_TONE[label]}>{label}</Badge>
      </h1>
      {!isClosed(batch) && <ChangeVariety batch={batch} current={variety} />}
      <VarietyPhoto variety={variety} />
      <dl className="facts">
        <dt>Plants</dt>
        <dd>{batch.plants}</dd>
        <dt>Sown</dt>
        <dd>{formatDate(batch.sowDate)}</dd>
        <dt>Transplanted</dt>
        <dd>
          {batch.transplantDate
            ? `${formatDate(batch.transplantDate)} into ${system?.name ?? '?'} (${batch.plantSitesUsed} sites)`
            : `expected ${formatDate(expectedTransplant(batch, variety))}`}
        </dd>
        <dt>Ready to sell</dt>
        <dd>
          {formatDate(expectedHarvest(batch, variety))}
          {batch.expectedHarvestOverride ? ' (adjusted)' : ' (expected)'}
        </dd>
        {batch.seedLot && (
          <>
            <dt>Seed lot</dt>
            <dd>{batch.seedLot}</dd>
          </>
        )}
        {batch.failReason && (
          <>
            <dt>Failed</dt>
            <dd>{batch.failReason}</dd>
          </>
        )}
      </dl>
      {batch.notes && <p className="note">{batch.notes}</p>}

      <StageActions batch={batch} systems={systems} allBatches={allBatches} />

      <BatchTasks batchId={id} />

      <HarvestList batch={batch} />

      <Section title="Observations">
        <ObservationForm batchId={id} />
        {observations.length === 0 && <Empty>Nothing logged yet.</Empty>}
        <ul className="list">
          {observations.map((o) => (
            <li key={o.id} className="row static">
              <span>
                <strong>{OBS_TYPES.find((t) => t.value === o.type)?.label}</strong> <small>{formatDate(o.date)}</small>
                {o.detail && <small>{o.detail}</small>}
              </span>
            </li>
          ))}
        </ul>
      </Section>

      {reservoir && batch.transplantDate && <ReservoirHistory batch={batch} reservoir={reservoir} />}
    </div>
  )
}

function StageActions({ batch, systems, allBatches }: { batch: Batch; systems: GrowSystem[]; allBatches: Batch[] }) {
  const [mode, setMode] = useState<'none' | 'transplant' | 'harvest' | 'fail' | 'adjust'>('none')
  if (isClosed(batch)) return null
  const id = batch.id!

  return (
    <Section title="Next step">
      {mode === 'none' && (
        <div className="buttons">
          {batch.stage === 'sown' && (
            <button className="primary" onClick={() => setMode('transplant')}>
              Transplant into a system
            </button>
          )}
          {(batch.stage === 'transplanted' || batch.stage === 'harvesting') && (
            <button className="primary" onClick={() => setMode('harvest')}>
              Log heads sold or cut
            </button>
          )}
          {batch.stage === 'harvesting' && (
            <button
              onClick={async () => {
                await db.batches.update(id, { stage: 'finished' })
                await syncBatchTasks(id)
              }}
            >
              Finish batch (frees plant sites)
            </button>
          )}
          {batch.stage !== 'sown' && <button onClick={() => setMode('adjust')}>Adjust ready-to-sell date</button>}
          <button className="quiet" onClick={() => setMode('fail')}>
            Mark failed
          </button>
        </div>
      )}
      {mode === 'transplant' && (
        <TransplantForm batch={batch} systems={systems} allBatches={allBatches} onDone={() => setMode('none')} />
      )}
      {mode === 'harvest' && <HarvestForm batch={batch} onDone={() => setMode('none')} />}
      {mode === 'fail' && <FailForm id={id} onDone={() => setMode('none')} />}
      {mode === 'adjust' && <AdjustHarvestForm batch={batch} onDone={() => setMode('none')} />}
    </Section>
  )
}

function TransplantForm({
  batch,
  systems,
  allBatches,
  onDone,
}: {
  batch: Batch
  systems: GrowSystem[]
  allBatches: Batch[]
  onDone: () => void
}) {
  const options = systems.filter((s) => !s.archived).map((s) => ({ s, free: freeSites(s, allBatches, batch.id) }))
  const [systemId, setSystemId] = useState(options.find((o) => o.free > 0)?.s.id ?? options[0]?.s.id ?? '')
  const [sites, setSites] = useState(String(batch.plants))
  const [date, setDate] = useState(todayISO())
  const [error, setError] = useState('')

  if (options.length === 0) {
    return (
      <Empty>
        Add a growing system in <Link to="/setup">Setup</Link> first.
      </Empty>
    )
  }

  async function save(e: FormEvent) {
    e.preventDefault()
    const n = parseNum(sites)
    const chosen = options.find((o) => o.s.id === systemId)
    if (!chosen) return setError('Choose a system.')
    if (n === undefined || n <= 0) return setError('Enter the plant sites used.')
    if (n > chosen.free) return setError(`${chosen.s.name} has only ${chosen.free} free sites.`)
    if (!date || date < batch.sowDate) return setError('Transplant date must be on or after the sowing date.')
    await db.batches.update(batch.id!, {
      stage: 'transplanted',
      systemId,
      plantSitesUsed: Math.round(n),
      transplantDate: date,
    })
    await syncBatchTasks(batch.id!)
    onDone()
  }

  return (
    <form className="card form" onSubmit={save}>
      <Field label="System">
        <select value={systemId} onChange={(e) => setSystemId(e.target.value)}>
          {options.map(({ s, free }) => (
            <option key={s.id} value={s.id}>
              {s.name} — {free} of {s.plantSites} sites free
            </option>
          ))}
        </select>
      </Field>
      <div className="grid2">
        <Field label="Plant sites used">
          <input inputMode="numeric" value={sites} onChange={(e) => setSites(e.target.value)} />
        </Field>
        <Field label="Date">
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
      </div>
      <ErrorText>{error}</ErrorText>
      <div className="buttons">
        <button type="submit" className="primary">
          Save transplant
        </button>
        <button type="button" onClick={onDone}>
          Cancel
        </button>
      </div>
    </form>
  )
}

function HarvestForm({ batch, onDone }: { batch: Batch; onDone: () => void }) {
  const [date, setDate] = useState(todayISO())
  const [a, setA] = useState('')
  const [b, setB] = useState('')
  const [rejected, setRejected] = useState('')
  const [reason, setReason] = useState('')
  const [finish, setFinish] = useState(false)
  const [error, setError] = useState('')

  async function save(e: FormEvent) {
    e.preventDefault()
    const counts = [a, b, rejected].map((s) => (s.trim() === '' ? 0 : parseNum(s)))
    if (counts.some((n) => n === undefined || n < 0 || !Number.isInteger(n))) return setError('Use whole numbers of heads.')
    const [gradeA, gradeB, rej] = counts as number[]
    if (gradeA + gradeB + rej === 0) return setError('Enter at least one head.')
    if (!date || (batch.transplantDate && date < batch.transplantDate)) return setError('Harvest date must be on or after transplant.')
    await logHarvest(batch, { date, gradeA, gradeB, rejected: rej, rejectReason: reason.trim() || undefined, finish })
    onDone()
  }

  return (
    <form className="card form" onSubmit={save}>
      <div className="grid3">
        <Field label="Grade A">
          <input inputMode="numeric" value={a} onChange={(e) => setA(e.target.value)} autoFocus />
        </Field>
        <Field label="Grade B">
          <input inputMode="numeric" value={b} onChange={(e) => setB(e.target.value)} />
        </Field>
        <Field label="Rejected">
          <input inputMode="numeric" value={rejected} onChange={(e) => setRejected(e.target.value)} />
        </Field>
      </div>
      {parseNum(rejected) ? (
        <Field label="Why rejected?">
          <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. tipburn, bolted, small" />
        </Field>
      ) : null}
      <Field label="Date">
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      </Field>
      <label className="check">
        <input type="checkbox" checked={finish} onChange={(e) => setFinish(e.target.checked)} />
        Last cut: finish this batch and free its plant sites
      </label>
      <p className="note">
        For heads sold or thrown away outside an order. Delivering an order logs its harvest by itself.
      </p>
      <ErrorText>{error}</ErrorText>
      <div className="buttons">
        <button type="submit" className="primary">
          Save harvest
        </button>
        <button type="button" onClick={onDone}>
          Cancel
        </button>
      </div>
    </form>
  )
}

/** The batch's schedule: tasks created from its variety's growing days. */
function BatchTasks({ batchId }: { batchId: string }) {
  const tasks = useLiveQuery(() => db.tasks.where('id').startsWith(batchTaskId(batchId, '')).sortBy('due'), [batchId])
  const now = useNow().getTime()
  if (!tasks || tasks.length === 0) return null
  return (
    <Section title="Schedule">
      <ul className="list">
        {tasks.map((t) => {
          const overdue = !t.doneAt && Date.parse(t.due) < now
          return (
            <li key={t.id} className={`row static task ${overdue ? 'alert-bad' : ''} ${t.doneAt ? 'done' : ''}`}>
              <input
                type="checkbox"
                aria-label={`Done: ${t.title}`}
                checked={!!t.doneAt}
                onChange={(e) => db.tasks.update(t.id!, { doneAt: e.target.checked ? new Date().toISOString() : undefined })}
              />
              <span>
                {t.title}
                <small>
                  {t.doneAt ? `Done ${formatDateTime(t.doneAt)}` : `${overdue ? 'Overdue · ' : 'Due '}${formatDate(toISODate(new Date(t.due)))}`}
                </small>
              </span>
            </li>
          )
        })}
      </ul>
      <p className="note">Made automatically from the variety's growing days. Dates move when you transplant or adjust the ready-to-sell date.</p>
    </Section>
  )
}

function HarvestList({ batch }: { batch: Batch }) {
  const harvests = useLiveQuery(() => db.harvests.where('batchId').equals(batch.id!).sortBy('date'), [batch.id])
  const [error, setError] = useState('')
  if (!harvests || harvests.length === 0) return null
  const sold = harvests.reduce((s, h) => s + h.gradeA + h.gradeB, 0)
  const rej = harvests.reduce((s, h) => s + h.rejected, 0)
  return (
    <Section title="Heads sold or cut">
      <p>
        <strong>{sold}</strong> sellable heads, {rej} rejected · yield {Math.round((sold / batch.plants) * 100)}% of{' '}
        {batch.plants} plants
        {(batch.stage === 'transplanted' || batch.stage === 'harvesting') &&
          ` · ${plantsLeft(batch, harvests)} of ${plantsIn(batch)} still in the system`}
      </p>
      <ErrorText>{error}</ErrorText>
      <ul className="list">
        {harvests.map((h) => (
          <li key={h.id} className="row static">
            <span>
              <strong>{formatDate(h.date)}</strong>
              <small>
                A {h.gradeA} · B {h.gradeB} · rejected {h.rejected}
                {h.rejectReason && ` (${h.rejectReason})`}
              </small>
            </span>
            {h.orderId ? (
              <Link className="push-right" to={`/orders/${h.orderId}`}>
                Sold with order
              </Link>
            ) : (
              <button
                className="quiet push-right"
                onClick={async () => {
                  const ok = await undoHarvest(h)
                  setError(ok ? '' : 'These heads went with a delivered order, so it can’t be undone here.')
                }}
              >
                Undo
              </button>
            )}
          </li>
        ))}
      </ul>
    </Section>
  )
}

function FailForm({ id, onDone }: { id: string; onDone: () => void }) {
  const [reason, setReason] = useState('')
  async function save(e: FormEvent) {
    e.preventDefault()
    await db.batches.update(id, { stage: 'failed', failReason: reason.trim() || 'No reason given' })
    await syncBatchTasks(id)
    onDone()
  }
  return (
    <form className="card form" onSubmit={save}>
      <Field label="What went wrong?">
        <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. root rot, bolted" autoFocus />
      </Field>
      <div className="buttons">
        <button type="submit" className="danger">
          Mark failed
        </button>
        <button type="button" onClick={onDone}>
          Cancel
        </button>
      </div>
    </form>
  )
}

function AdjustHarvestForm({ batch, onDone }: { batch: Batch; onDone: () => void }) {
  const [date, setDate] = useState(batch.expectedHarvestOverride ?? '')
  async function save(e: FormEvent) {
    e.preventDefault()
    await db.batches.update(batch.id!, { expectedHarvestOverride: date || undefined })
    await syncBatchTasks(batch.id!)
    onDone()
  }
  return (
    <form className="card form" onSubmit={save}>
      <Field label="Ready to sell on" hint="Leave empty to use the variety's days.">
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      </Field>
      <div className="buttons">
        <button type="submit" className="primary">
          Save
        </button>
        <button type="button" onClick={onDone}>
          Cancel
        </button>
      </div>
    </form>
  )
}

function ObservationForm({ batchId }: { batchId: string }) {
  const [type, setType] = useState<ObservationType>('note')
  const [detail, setDetail] = useState('')
  const [date, setDate] = useState(todayISO())
  const [error, setError] = useState('')
  async function save(e: FormEvent) {
    e.preventDefault()
    if (type === 'note' && !detail.trim()) return setError('Write the note.')
    await db.observations.add({ batchId, type, detail: detail.trim(), date })
    setDetail('')
    setError('')
  }
  return (
    <form className="inline-form" onSubmit={save}>
      <select value={type} onChange={(e) => setType(e.target.value as ObservationType)} aria-label="Type">
        {OBS_TYPES.map((t) => (
          <option key={t.value} value={t.value}>
            {t.label}
          </option>
        ))}
      </select>
      <input type="date" value={date} onChange={(e) => setDate(e.target.value)} aria-label="Date" />
      <input value={detail} onChange={(e) => setDetail(e.target.value)} placeholder="Details" aria-label="Details" />
      <button type="submit">Add</button>
      <ErrorText>{error}</ErrorText>
    </form>
  )
}

function ReservoirHistory({ batch, reservoir }: { batch: Batch; reservoir: Reservoir }) {
  const readings = useLiveQuery(
    () => db.readings.where('reservoirId').equals(reservoir.id!).reverse().sortBy('at'),
    [reservoir.id],
  )
  if (!readings) return null
  const from = batch.transplantDate!
  const during = readings.filter((r) => toISODate(new Date(r.at)) >= from).slice(0, 10)
  return (
    <Section title={`${reservoir.name} readings while growing`}>
      {during.length === 0 && <Empty>No readings since transplant.</Empty>}
      <ul className="list">
        {during.map((r) => {
          const issues = readingIssues(r, reservoir)
          return (
            <li key={r.id} className="row static">
              <span>
                <strong>{formatDateTime(r.at)}</strong>{' '}
                {issues.length ? <Badge tone="bad">out of range</Badge> : <Badge tone="ok">ok</Badge>}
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
      <Link to={`/reservoirs/${reservoir.id}`}>Open {reservoir.name}</Link>
    </Section>
  )
}
