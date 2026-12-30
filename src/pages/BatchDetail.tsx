import { useLiveQuery } from 'dexie-react-hooks'
import { useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router-dom'
import { batchTaskId, syncBatchTasks } from '../batchTasks'
import { db, type Batch, type GrowSystem, type Harvest, type ObservationType, type Reservoir, type Variety } from '../db'
import { groupKey, groupOf, leadRow, rowCounts, sumCounts } from '../batchGroups'
import { LeafMark } from '../Logo'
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
  const varieties = useLiveQuery(() => db.varieties.toArray(), [])
  const systems = useLiveQuery(() => db.systems.toArray(), [])
  const allBatches = useLiveQuery(() => db.batches.toArray(), [])
  const reservoirs = useLiveQuery(() => db.reservoirs.toArray(), [])
  const harvests = useLiveQuery(() => db.harvests.toArray(), [])
  // Notes and checks belong to the batch's first row, so a batch with several varieties has one list.
  const obsId = batch ? groupKey(batch) : id
  const observations = useLiveQuery(
    () => db.observations.where('batchId').equals(obsId).reverse().sortBy('date'),
    [obsId],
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
  if (!batch || !varieties || !systems || !allBatches || !reservoirs || !observations || !harvests) return null

  const rows = groupOf(batch, allBatches)
  const main = rows[0]
  const mixed = rows.length > 1
  const vOf = (b: Batch) => varieties.find((v) => v.id === b.varietyId)
  const variety = vOf(main)
  if (!variety) return null

  const today = todayISO()
  const lead = leadRow(rows)
  const label = stageLabel(lead, vOf(lead) ?? variety, today)
  const system = systems.find((s) => s.id === lead.systemId)
  const reservoir = reservoirs.find((r) => r.id === system?.reservoirId)
  const plantsSown = rows.reduce((s, b) => s + b.plants, 0)
  const sitesUsed = rows.reduce((s, b) => s + (b.plantSitesUsed ?? 0), 0)

  return (
    <div className="page">
      <p>
        <Link to="/batches">← Batches</Link>
      </p>
      <h1>
        {mixed ? `#${main.no} · ${rows.length} varieties` : `#${main.no} ${variety.name}`}{' '}
        <Badge tone={STAGE_TONE[label]}>{label}</Badge>
      </h1>
      {!mixed && !isClosed(main) && <ChangeVariety batch={main} current={variety} />}
      {!mixed && <VarietyPhoto variety={variety} />}
      {mixed && <VarietyTable rows={rows} varieties={varieties} harvests={harvests} today={today} />}
      <dl className="facts">
        <dt>Plants</dt>
        <dd>{plantsSown}</dd>
        <dt>Sown</dt>
        <dd>{formatDate(main.sowDate)}</dd>
        <dt>Transplanted</dt>
        <dd>
          {main.transplantDate
            ? `${formatDate(main.transplantDate)} into ${systems.find((s) => s.id === main.systemId)?.name ?? '?'} (${sitesUsed} sites)`
            : `expected ${formatDate(expectedTransplant(main, variety))}`}
        </dd>
        {!mixed && (
          <>
            <dt>Ready to sell</dt>
            <dd>
              {formatDate(expectedHarvest(main, variety))}
              {main.expectedHarvestOverride ? ' (adjusted)' : ' (expected)'}
            </dd>
          </>
        )}
        {main.seedLot && (
          <>
            <dt>Seed lot</dt>
            <dd>{main.seedLot}</dd>
          </>
        )}
        {lead.failReason && (
          <>
            <dt>Failed</dt>
            <dd>{lead.failReason}</dd>
          </>
        )}
      </dl>
      {main.notes && <p className="note">{main.notes}</p>}

      <StageActions rows={rows} varieties={varieties} systems={systems} allBatches={allBatches} />

      <BatchTasks batchId={main.id!} />

      <HarvestList rows={rows} varieties={varieties} harvests={harvests} />

      <Section title="Observations">
        <ObservationForm batchId={obsId} />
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

      {reservoir && lead.transplantDate && <ReservoirHistory batch={lead} reservoir={reservoir} />}
    </div>
  )
}

/** A batch with several varieties: plants of each, with the batch total. */
function VarietyTable({ rows, varieties, harvests, today }: { rows: Batch[]; varieties: Variety[]; harvests: Harvest[]; today: string }) {
  const per = rows.map((b) => ({ b, v: varieties.find((v) => v.id === b.varietyId)!, c: rowCounts(b, harvests) }))
  const total = sumCounts(per.map((p) => p.c))
  return (
    <div className="variety-table-wrap">
      <table className="variety-table">
        <thead>
          <tr>
            <th scope="col">Variety</th>
            <th scope="col">Planted</th>
            <th scope="col">Left</th>
            <th scope="col">Sold</th>
            <th scope="col">Damaged</th>
          </tr>
        </thead>
        <tbody>
          {per.map(({ b, v, c }) => {
            const ready = expectedHarvest(b, v)
            return (
              <tr key={b.id} className={isClosed(b) ? 'closed' : undefined}>
                <th scope="row">
                  <span className="vt-name">
                    <span className="vt-photo">{v.photo ? <img src={v.photo} alt="" /> : <LeafMark size={22} />}</span>
                    <span>
                      {v.name}
                      <small>
                        {b.stage === 'finished'
                          ? 'Finished'
                          : b.stage === 'failed'
                            ? 'Failed'
                            : ready <= today
                              ? 'Ready now'
                              : `Ready ${formatDate(ready)}`}
                      </small>
                    </span>
                  </span>
                </th>
                <td>{c.planted}</td>
                <td>{c.left}</td>
                <td>{c.sold}</td>
                <td>{c.damaged}</td>
              </tr>
            )
          })}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row">Batch total</th>
            <td>{total.planted}</td>
            <td>{total.left}</td>
            <td>{total.sold}</td>
            <td>{total.damaged}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  )
}

function StageActions({
  rows,
  varieties,
  systems,
  allBatches,
}: {
  rows: Batch[]
  varieties: Variety[]
  systems: GrowSystem[]
  allBatches: Batch[]
}) {
  const [mode, setMode] = useState<'none' | 'transplant' | 'harvest' | 'fail' | 'adjust'>('none')
  const open = rows.filter((b) => !isClosed(b))
  if (open.length === 0) return null
  const sown = open.filter((b) => b.stage === 'sown')
  const growing = open.filter((b) => b.stage === 'transplanted' || b.stage === 'harvesting')
  const all = rows.length > 1 ? ' (all varieties)' : ''

  return (
    <Section title="Next step">
      {mode === 'none' && (
        <div className="buttons">
          {sown.length > 0 && (
            <button className="primary" onClick={() => setMode('transplant')}>
              Transplant into a system
            </button>
          )}
          {growing.length > 0 && (
            <button className="primary" onClick={() => setMode('harvest')}>
              Log heads sold or cut
            </button>
          )}
          {open.some((b) => b.stage === 'harvesting') && (
            <button
              onClick={async () => {
                for (const b of open.filter((x) => x.stage !== 'sown')) await db.batches.update(b.id!, { stage: 'finished' })
                await syncBatchTasks(rows[0].id!)
              }}
            >
              Finish batch{all} (frees plant sites)
            </button>
          )}
          {growing.length > 0 && <button onClick={() => setMode('adjust')}>Adjust ready-to-sell date</button>}
          <button className="quiet" onClick={() => setMode('fail')}>
            Mark failed
          </button>
        </div>
      )}
      {/* Each form shows only while it has varieties to act on: saving changes the lists. */}
      {mode === 'transplant' && sown.length > 0 && (
        <TransplantForm rows={sown} systems={systems} allBatches={allBatches} onDone={() => setMode('none')} />
      )}
      {mode === 'harvest' && growing.length > 0 && <HarvestForm rows={growing} varieties={varieties} onDone={() => setMode('none')} />}
      {mode === 'fail' && <FailForm rows={open} onDone={() => setMode('none')} />}
      {mode === 'adjust' && growing.length > 0 && <AdjustHarvestForm rows={growing} onDone={() => setMode('none')} />}
    </Section>
  )
}

function TransplantForm({
  rows,
  systems,
  allBatches,
  onDone,
}: {
  rows: Batch[]
  systems: GrowSystem[]
  allBatches: Batch[]
  onDone: () => void
}) {
  const batch = rows[0]
  const plants = rows.reduce((s, b) => s + b.plants, 0)
  const options = systems.filter((s) => !s.archived).map((s) => ({ s, free: freeSites(s, allBatches, batch.id) }))
  const [systemId, setSystemId] = useState(options.find((o) => o.free > 0)?.s.id ?? options[0]?.s.id ?? '')
  const [sites, setSites] = useState(String(plants))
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
    // Several varieties share the sites by how many plants each has; the last takes the rounding.
    const total = Math.round(n)
    let given = 0
    for (const [i, b] of rows.entries()) {
      const share = i === rows.length - 1 ? total - given : Math.round((total * b.plants) / plants)
      given += share
      await db.batches.update(b.id!, { stage: 'transplanted', systemId, plantSitesUsed: share, transplantDate: date })
    }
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

function HarvestForm({ rows, varieties, onDone }: { rows: Batch[]; varieties: Variety[]; onDone: () => void }) {
  const [rowId, setRowId] = useState(rows[0].id!)
  const batch = rows.find((b) => b.id === rowId) ?? rows[0]
  const [date, setDate] = useState(todayISO())
  const [a, setA] = useState('')
  const [b, setB] = useState('')
  const [rejected, setRejected] = useState('')
  const [reason, setReason] = useState('')
  const [finish, setFinish] = useState(false)
  const [error, setError] = useState('')
  const v = varieties.find((x) => x.id === batch.varietyId)
  const readyOn = v ? expectedHarvest(batch, v) : todayISO()
  const notReady = date < readyOn

  async function save(e: FormEvent) {
    e.preventDefault()
    const counts = [a, b, rejected].map((s) => (s.trim() === '' ? 0 : parseNum(s)))
    if (counts.some((n) => n === undefined || n < 0 || !Number.isInteger(n))) return setError('Use whole numbers of heads.')
    const [gradeA, gradeB, rej] = counts as number[]
    if (gradeA + gradeB + rej === 0) return setError('Enter at least one head.')
    if (!date || (batch.transplantDate && date < batch.transplantDate)) return setError('Harvest date must be on or after transplant.')
    try {
      await logHarvest(batch, { date, gradeA, gradeB, rejected: rej, rejectReason: reason.trim() || undefined, finish })
      onDone()
    } catch (err) {
      setError((err as Error).message)
    }
  }

  return (
    <form className="card form" onSubmit={save}>
      {rows.length > 1 && (
        <Field label="Variety">
          <select value={rowId} onChange={(e) => setRowId(e.target.value)}>
            {rows.map((b) => (
              <option key={b.id} value={b.id}>
                {varieties.find((v) => v.id === b.varietyId)?.name ?? '?'}
              </option>
            ))}
          </select>
        </Field>
      )}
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
        Last cut: finish {rows.length > 1 ? 'this variety' : 'this batch'} and free its plant sites
      </label>
      {notReady && (
        <p className="note alert-warn">
          Still growing: ready to sell on {formatDate(readyOn)}. Until then only damaged plants (Rejected) can be logged. If
          it grew faster, use Adjust ready-to-sell date.
        </p>
      )}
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

function HarvestList({ rows, varieties, harvests: all }: { rows: Batch[]; varieties: Variety[]; harvests: Harvest[] }) {
  const [error, setError] = useState('')
  const ids = new Set(rows.map((b) => b.id))
  const harvests = all.filter((h) => ids.has(h.batchId)).sort((a, b) => a.date.localeCompare(b.date))
  if (harvests.length === 0) return null
  const mixed = rows.length > 1
  const nameOf = (batchId: string) =>
    varieties.find((v) => v.id === rows.find((b) => b.id === batchId)?.varietyId)?.name ?? '?'
  const plants = rows.reduce((s, b) => s + b.plants, 0)
  const growing = rows.filter((b) => b.stage === 'transplanted' || b.stage === 'harvesting')
  const sold = harvests.reduce((s, h) => s + h.gradeA + h.gradeB, 0)
  const rej = harvests.reduce((s, h) => s + h.rejected, 0)
  return (
    <Section title="Heads sold or cut">
      <p>
        <strong>{sold}</strong> sellable heads, {rej} rejected · yield {Math.round((sold / plants) * 100)}% of {plants}{' '}
        plants
        {growing.length > 0 &&
          ` · ${growing.reduce((s, b) => s + plantsLeft(b, all), 0)} of ${growing.reduce((s, b) => s + plantsIn(b), 0)} still in the system`}
      </p>
      <ErrorText>{error}</ErrorText>
      <ul className="list">
        {harvests.map((h) => (
          <li key={h.id} className="row static">
            <span>
              <strong>
                {formatDate(h.date)}
                {mixed && ` · ${nameOf(h.batchId)}`}
              </strong>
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

function FailForm({ rows, onDone }: { rows: Batch[]; onDone: () => void }) {
  const [reason, setReason] = useState('')
  async function save(e: FormEvent) {
    e.preventDefault()
    for (const b of rows) await db.batches.update(b.id!, { stage: 'failed', failReason: reason.trim() || 'No reason given' })
    await syncBatchTasks(rows[0].id!)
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

function AdjustHarvestForm({ rows, onDone }: { rows: Batch[]; onDone: () => void }) {
  const [date, setDate] = useState(rows[0].expectedHarvestOverride ?? '')
  async function save(e: FormEvent) {
    e.preventDefault()
    for (const b of rows) await db.batches.update(b.id!, { expectedHarvestOverride: date || undefined })
    await syncBatchTasks(rows[0].id!)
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
