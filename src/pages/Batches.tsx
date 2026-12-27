import { useLiveQuery } from 'dexie-react-hooks'
import { useState, type FormEvent } from 'react'
import { syncBatchTasks } from '../batchTasks'
import { db, nextNo, type Batch, type Variety } from '../db'
import { expectedHarvest, expectedTransplant, formatDate, isClosed, parseNum, relativeDays, stageLabel, todayISO } from '../logic'
import { STAGE_TONE } from '../hooks'
import { BatchCard } from '../BatchCard'
import { plantsIn, plantsLeft } from '../harvest'
import { LETTUCE_PRESETS, missingPresets } from '../lettuce'
import { Empty, ErrorText, Field } from '../ui'

const LAST_VARIETY_KEY = 'leaflog.lastVarietyId'

export function Batches() {
  const batches = useLiveQuery(() => db.batches.toArray(), [])
  const varieties = useLiveQuery(() => db.varieties.toArray(), [])
  const systems = useLiveQuery(() => db.systems.toArray(), [])
  const harvests = useLiveQuery(() => db.harvests.toArray(), [])
  const [tab, setTab] = useState<'active' | 'closed'>('active')
  const [adding, setAdding] = useState(false)
  if (!batches || !varieties || !systems || !harvests) return null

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
        {!adding && (
          <button className="primary" onClick={() => setAdding(true)}>
            + New batch
          </button>
        )}
      </div>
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
      <ul className="batch-cards">
        {rows.map(({ b, v, harvest }) => {
          const label = stageLabel(b, v, today)
          const own = harvests.filter((h) => h.batchId === b.id)
          // Quantities once plants are in the system; a sown batch is still in plugs.
          const counts =
            b.stage === 'sown' || b.stage === 'failed'
              ? undefined
              : {
                  planted: plantsIn(b),
                  left: b.stage === 'finished' ? 0 : plantsLeft(b, harvests),
                  sold: own.reduce((s, h) => s + h.gradeA + h.gradeB, 0),
                  damaged: own.reduce((s, h) => s + h.rejected, 0),
                }
          const when = [
            `${b.plants} plants sown ${formatDate(b.sowDate)}`,
            b.stage === 'sown' && `transplant ${relativeDays(expectedTransplant(b, v), today)}`,
            !isClosed(b) &&
              (harvest <= today
                ? `ready since ${formatDate(harvest)}`
                : `ready ${relativeDays(harvest, today)} (${formatDate(harvest)})`),
            b.stage === 'failed' && b.failReason,
          ]
            .filter(Boolean)
            .join(' · ')
          return (
            <li key={b.id}>
              <BatchCard
                to={`/batches/${b.id}`}
                title={`#${b.no} ${v.name}`}
                photo={v.photo ?? null}
                meta={b.systemId !== undefined ? (systemName.get(b.systemId) ?? '?') : undefined}
                chip={label}
                tone={STAGE_TONE[label]}
                sellable={label === 'Ready to sell' || label === 'Selling'}
                counts={counts}
                when={when}
              />
            </li>
          )
        })}
      </ul>
    </div>
  )
}

function NewBatchForm({ varieties, onDone }: { varieties: Variety[]; onDone: () => void }) {
  const remembered = localStorage.getItem(LAST_VARIETY_KEY)
  const presets = missingPresets(varieties)
  // A value is a variety id, or "preset:<key>" for a lettuce the farm hasn't added yet.
  const [varietyId, setVarietyId] = useState<string>(
    varieties.some((v) => v.id === remembered)
      ? remembered!
      : (varieties[0]?.id ?? `preset:${presets[0]?.key ?? LETTUCE_PRESETS[0].key}`),
  )
  const [sowDate, setSowDate] = useState(todayISO())
  const [plants, setPlants] = useState('')
  const [seedLot, setSeedLot] = useState('')
  const [notes, setNotes] = useState('')
  const [error, setError] = useState('')

  const preset = varietyId.startsWith('preset:')
    ? LETTUCE_PRESETS.find((p) => `preset:${p.key}` === varietyId)
    : undefined
  // New varieties start at the price the farm uses most; change it in Setup.
  const usualPrice = mostCommon(varieties.map((x) => x.pricePerHead).filter((p) => p > 0)) ?? 0
  const v: Variety = preset
    ? {
        name: preset.name,
        type: preset.type,
        daysToTransplant: preset.daysToTransplant,
        daysToHarvest: preset.daysToHarvest,
        pricePerHead: usualPrice,
        archived: false,
      }
    : varieties.find((x) => x.id === varietyId)!
  const preview: Batch = { varietyId, sowDate, plants: 0, stage: 'sown', createdAt: '' }

  async function save(e: FormEvent) {
    e.preventDefault()
    const n = parseNum(plants)
    if (n === undefined || n <= 0) return setError('Enter the number of plants sown.')
    if (!sowDate) return setError('Enter the sowing date.')
    const chosenId = preset ? await db.varieties.add({ ...v }) : varietyId
    const id = await db.batches.add({
      no: await nextNo('batches'),
      varietyId: chosenId!,
      sowDate,
      plants: Math.round(n),
      seedLot: seedLot.trim() || undefined,
      notes: notes.trim() || undefined,
      stage: 'sown',
      createdAt: new Date().toISOString(),
    })
    await syncBatchTasks(id!)
    localStorage.setItem(LAST_VARIETY_KEY, String(chosenId))
    onDone()
  }

  return (
    <form className="card form" onSubmit={save}>
      <Field label="Variety" hint={preset ? 'New — added to your varieties when you save. Change days and price in Setup.' : undefined}>
        <select value={varietyId} onChange={(e) => setVarietyId(e.target.value)}>
          {varieties.length > 0 && (
            <optgroup label="Your varieties">
              {varieties.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </optgroup>
          )}
          {presets.length > 0 && (
            <optgroup label="More lettuce">
              {presets.map((p) => (
                <option key={p.key} value={`preset:${p.key}`}>
                  {p.name}
                </option>
              ))}
            </optgroup>
          )}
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

function mostCommon(values: number[]): number | undefined {
  const counts = new Map<number, number>()
  for (const x of values) counts.set(x, (counts.get(x) ?? 0) + 1)
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0]
}
