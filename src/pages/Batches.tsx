import { useLiveQuery } from 'dexie-react-hooks'
import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { syncBatchTasks } from '../batchTasks'
import { db, nextNo, type Batch, type Variety } from '../db'
import { expectedHarvest, expectedTransplant, formatDate, isClosed, parseNum, relativeDays, stageLabel, todayISO } from '../logic'
import { STAGE_TONE } from '../hooks'
import { Badge, Empty, ErrorText, Field } from '../ui'

const LAST_VARIETY_KEY = 'leaflog.lastVarietyId'

export function Batches() {
  const batches = useLiveQuery(() => db.batches.toArray(), [])
  const varieties = useLiveQuery(() => db.varieties.toArray(), [])
  const systems = useLiveQuery(() => db.systems.toArray(), [])
  const [tab, setTab] = useState<'active' | 'closed'>('active')
  const [adding, setAdding] = useState(false)
  if (!batches || !varieties || !systems) return null

  const today = todayISO()
  const variety = new Map(varieties.map((v) => [v.id!, v]))
  const systemName = new Map(systems.map((s) => [s.id!, s.name]))
  const rows = batches
    .filter((b) => (tab === 'active' ? !isClosed(b) : isClosed(b)))
    .flatMap((b) => {
      const v = variety.get(b.varietyId)
      return v ? [{ b, v, harvest: expectedHarvest(b, v) }] : []
    })
    .sort((x, y) => (tab === 'active' ? x.harvest.localeCompare(y.harvest) : y.b.sowDate.localeCompare(x.b.sowDate)))

  const activeVarieties = varieties.filter((v) => !v.archived)

  return (
    <div className="page">
      <div className="section-head">
        <h1>Batches</h1>
        {!adding && activeVarieties.length > 0 && (
          <button className="primary" onClick={() => setAdding(true)}>
            + New batch
          </button>
        )}
      </div>
      {activeVarieties.length === 0 && (
        <Empty>
          Add a variety in <Link to="/setup">Setup</Link> before sowing a batch.
        </Empty>
      )}
      {adding && <NewBatchForm varieties={activeVarieties} onDone={() => setAdding(false)} />}

      <div className="tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'active'} onClick={() => setTab('active')}>
          Active
        </button>
        <button role="tab" aria-selected={tab === 'closed'} onClick={() => setTab('closed')}>
          Finished
        </button>
      </div>

      {rows.length === 0 && <Empty>{tab === 'active' ? 'No active batches.' : 'No finished batches yet.'}</Empty>}
      <ul className="list">
        {rows.map(({ b, v, harvest }) => {
          const label = stageLabel(b, v, today)
          return (
            <li key={b.id}>
              <Link className="row" to={`/batches/${b.id}`}>
                <span>
                  <strong>
                    #{b.no} {v.name}
                  </strong>{' '}
                  <Badge tone={STAGE_TONE[label]}>{label}</Badge>
                  <small>
                    {b.plants} plants · sown {formatDate(b.sowDate)}
                    {b.systemId !== undefined && ` · ${systemName.get(b.systemId) ?? '?'}`}
                  </small>
                  <small>
                    {b.stage === 'sown'
                      ? `Transplant ${relativeDays(expectedTransplant(b, v), today)} · `
                      : ''}
                    {!isClosed(b) && `Ready to sell ${relativeDays(harvest, today)} (${formatDate(harvest)})`}
                  </small>
                </span>
              </Link>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

function NewBatchForm({ varieties, onDone }: { varieties: Variety[]; onDone: () => void }) {
  const remembered = localStorage.getItem(LAST_VARIETY_KEY)
  const [varietyId, setVarietyId] = useState<string>(
    varieties.some((v) => v.id === remembered) ? remembered! : varieties[0].id!,
  )
  const [sowDate, setSowDate] = useState(todayISO())
  const [plants, setPlants] = useState('')
  const [seedLot, setSeedLot] = useState('')
  const [notes, setNotes] = useState('')
  const [error, setError] = useState('')

  const v = varieties.find((x) => x.id === varietyId)!
  const preview: Batch = { varietyId, sowDate, plants: 0, stage: 'sown', createdAt: '' }

  async function save(e: FormEvent) {
    e.preventDefault()
    const n = parseNum(plants)
    if (n === undefined || n <= 0) return setError('Enter the number of plants sown.')
    if (!sowDate) return setError('Enter the sowing date.')
    const id = await db.batches.add({
      no: await nextNo('batches'),
      varietyId,
      sowDate,
      plants: Math.round(n),
      seedLot: seedLot.trim() || undefined,
      notes: notes.trim() || undefined,
      stage: 'sown',
      createdAt: new Date().toISOString(),
    })
    await syncBatchTasks(id!)
    localStorage.setItem(LAST_VARIETY_KEY, String(varietyId))
    onDone()
  }

  return (
    <form className="card form" onSubmit={save}>
      <Field label="Variety">
        <select value={varietyId} onChange={(e) => setVarietyId(e.target.value)}>
          {varieties.map((x) => (
            <option key={x.id} value={x.id}>
              {x.name}
            </option>
          ))}
        </select>
      </Field>
      <div className="grid2">
        <Field label="Sown on">
          <input type="date" value={sowDate} onChange={(e) => setSowDate(e.target.value)} />
        </Field>
        <Field label="Plants (plugs)">
          <input inputMode="numeric" value={plants} onChange={(e) => setPlants(e.target.value)} autoFocus />
        </Field>
      </div>
      {sowDate && (
        <p className="note">
          Transplant around {formatDate(expectedTransplant(preview, v))}, harvest around{' '}
          {formatDate(expectedHarvest(preview, v))}.
        </p>
      )}
      <Field label="Seed lot" hint="Optional">
        <input value={seedLot} onChange={(e) => setSeedLot(e.target.value)} />
      </Field>
      <Field label="Notes" hint="Optional">
        <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </Field>
      <ErrorText>{error}</ErrorText>
      <div className="buttons">
        <button type="submit" className="primary">
          Save batch
        </button>
        <button type="button" onClick={onDone}>
          Cancel
        </button>
      </div>
    </form>
  )
}
