import { useLiveQuery } from 'dexie-react-hooks'
import { useState, type FormEvent } from 'react'
import { syncBatchTasks } from '../batchTasks'
import { db, nextNo, uuid, type Batch, type Variety } from '../db'
import { expectedHarvest, expectedTransplant, formatDate, isClosed, parseNum, relativeDays, stageLabel, todayISO } from '../logic'
import { STAGE_TONE } from '../hooks'
import { BatchCard } from '../BatchCard'
import { groupBatches, leadRow, rowCounts, sumCounts } from '../batchGroups'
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
  // A batch is open while any of its varieties is still open.
  const cards = groupBatches(batches.filter((b) => variety.has(b.varietyId)))
    .filter((rows) => (tab === 'active' ? rows.some((b) => !isClosed(b)) : rows.every(isClosed)))
    .map((rows) => {
      const open = rows.filter((b) => !isClosed(b))
      const harvest = (open.length ? open : rows).map((b) => expectedHarvest(b, variety.get(b.varietyId)!)).sort()[0]
      return { rows, harvest }
    })
    .sort((x, y) => (tab === 'active' ? x.harvest.localeCompare(y.harvest) : y.rows[0].sowDate.localeCompare(x.rows[0].sowDate)))

  // Plants of each variety across all open batches (in the system, or still in plugs).
  const growing = new Map<string, number>()
  for (const b of batches.filter((x) => !isClosed(x) && variety.has(x.varietyId))) {
    growing.set(b.varietyId, (growing.get(b.varietyId) ?? 0) + rowCounts(b, harvests).left)
  }
  const growingList = [...growing].filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1])
  const growingTotal = growingList.reduce((s, [, n]) => s + n, 0)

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

      {tab === 'active' && growingList.length > 0 && (
        <section className="growing-now" aria-label="Growing now by variety">
          <h2>Growing now</h2>
          <ul>
            {growingList.map(([id, n]) => (
              <li key={id}>
                <span>{variety.get(id)!.name}</span>
                <b>{n}</b>
              </li>
            ))}
            <li className="total">
              <span>Total</span>
              <b>{growingTotal}</b>
            </li>
          </ul>
        </section>
      )}

      {cards.length === 0 && <Empty>{tab === 'active' ? 'No active batches.' : 'No finished batches yet.'}</Empty>}
      <ul className="batch-cards">
        {cards.map(({ rows, harvest }) => {
          const main = rows[0]
          const lead = leadRow(rows)
          const v = variety.get(main.varietyId)!
          const label = stageLabel(lead, variety.get(lead.varietyId)!, today)
          const per = rows.map((b) => ({ b, v: variety.get(b.varietyId)!, c: rowCounts(b, harvests) }))
          const total = sumCounts(per.map((p) => p.c))
          const plantsSown = rows.reduce((s, b) => s + b.plants, 0)
          // Quantities once plants are in the system; a sown batch is still in plugs.
          const inSystem = rows.some((b) => b.stage !== 'sown' && b.stage !== 'failed')
          const when = [
            `${plantsSown} plants sown ${formatDate(main.sowDate)}`,
            lead.stage === 'sown' && `transplant ${relativeDays(expectedTransplant(main, v), today)}`,
            rows.some((b) => !isClosed(b)) &&
              (harvest <= today
                ? `ready since ${formatDate(harvest)}`
                : `ready ${relativeDays(harvest, today)} (${formatDate(harvest)})`),
            lead.stage === 'failed' && lead.failReason,
          ]
            .filter(Boolean)
            .join(' · ')
          const mixed = rows.length > 1
          return (
            <li key={main.id}>
              <BatchCard
                to={`/batches/${main.id}`}
                title={mixed ? `#${main.no}` : `#${main.no} ${v.name}`}
                photo={per.find((p) => p.v.photo)?.v.photo ?? null}
                meta={
                  [mixed && `${rows.length} varieties`, lead.systemId !== undefined && (systemName.get(lead.systemId) ?? '?')]
                    .filter(Boolean)
                    .join(' · ') || undefined
                }
                chip={label}
                tone={STAGE_TONE[label]}
                sellable={label === 'Ready to sell' || label === 'Selling'}
                counts={inSystem ? total : undefined}
                varieties={
                  mixed
                    ? per.map((p) => ({ name: p.v.name, count: p.c.left, closed: isClosed(p.b) }))
                    : undefined
                }
                when={when}
              />
            </li>
          )
        })}
      </ul>
    </div>
  )
}

interface Line {
  key: string
  varietyId: string // a variety id, or "preset:<key>" for a lettuce the farm hasn't added yet
  plants: string
}

function NewBatchForm({ varieties, onDone }: { varieties: Variety[]; onDone: () => void }) {
  const remembered = localStorage.getItem(LAST_VARIETY_KEY)
  const presets = missingPresets(varieties)
  const firstChoice = varieties.some((v) => v.id === remembered)
    ? remembered!
    : (varieties[0]?.id ?? `preset:${presets[0]?.key ?? LETTUCE_PRESETS[0].key}`)
  const [lines, setLines] = useState<Line[]>([{ key: uuid(), varietyId: firstChoice, plants: '' }])
  const [sowDate, setSowDate] = useState(todayISO())
  const [seedLot, setSeedLot] = useState('')
  const [notes, setNotes] = useState('')
  const [error, setError] = useState('')

  // New varieties start at the price the farm uses most; change it in Setup.
  const usualPrice = mostCommon(varieties.map((x) => x.pricePerHead).filter((p) => p > 0)) ?? 0
  const varietyFor = (choice: string): Variety => {
    const p = LETTUCE_PRESETS.find((x) => `preset:${x.key}` === choice)
    return p
      ? { name: p.name, type: p.type, daysToTransplant: p.daysToTransplant, daysToHarvest: p.daysToHarvest, pricePerHead: usualPrice, archived: false }
      : varieties.find((x) => x.id === choice)!
  }
  const mixed = lines.length > 1
  const total = lines.reduce((s, l) => s + (parseNum(l.plants) ?? 0), 0)

  const update = (i: number, patch: Partial<Line>) => setLines(lines.map((l, k) => (k === i ? { ...l, ...patch } : l)))
  function addLine() {
    const used = new Set(lines.map((l) => l.varietyId))
    const next =
      varieties.find((v) => !used.has(v.id!))?.id ?? presets.map((p) => `preset:${p.key}`).find((k) => !used.has(k)) ?? firstChoice
    setLines([...lines, { key: uuid(), varietyId: next, plants: '' }])
  }

  async function save(e: FormEvent) {
    e.preventDefault()
    const counts = lines.map((l) => parseNum(l.plants))
    if (counts.some((n) => n === undefined || n <= 0))
      return setError(mixed ? 'Enter the plants sown for each variety.' : 'Enter the number of plants sown.')
    if (new Set(lines.map((l) => l.varietyId)).size < lines.length) return setError('Each variety can be in the batch once.')
    if (!sowDate) return setError('Enter the sowing date.')
    const no = await nextNo('batches')
    const ids = lines.map(() => uuid())
    const createdAt = new Date().toISOString()
    for (const [i, l] of lines.entries()) {
      const varietyId = l.varietyId.startsWith('preset:') ? await db.varieties.add({ ...varietyFor(l.varietyId) }) : l.varietyId
      await db.batches.add({
        id: ids[i],
        no,
        varietyId: varietyId!,
        sowDate,
        plants: Math.round(counts[i]!),
        seedLot: seedLot.trim() || undefined,
        notes: notes.trim() || undefined,
        stage: 'sown',
        createdAt,
        group: mixed ? ids[0] : undefined,
      })
      if (i === 0) localStorage.setItem(LAST_VARIETY_KEY, String(varietyId))
    }
    await syncBatchTasks(ids[0])
    onDone()
  }

  const first = varietyFor(lines[0].varietyId)
  const preview: Batch = { varietyId: lines[0].varietyId, sowDate, plants: 0, stage: 'sown', createdAt: '' }

  return (
    <form className="card form" onSubmit={save}>
      <div className="mix-lines">
        {lines.map((l, i) => (
          <div className="mix-line" key={l.key}>
            <Field label={i === 0 ? 'Variety' : `Variety ${i + 1}`}>
              <select value={l.varietyId} onChange={(e) => update(i, { varietyId: e.target.value })}>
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
            <Field label="Plants">
              <input
                inputMode="numeric"
                value={l.plants}
                onChange={(e) => update(i, { plants: e.target.value })}
                autoFocus={i === lines.length - 1}
              />
            </Field>
            {mixed && (
              <button
                type="button"
                className="quiet mix-remove"
                aria-label={`Remove ${varietyFor(l.varietyId).name}`}
                onClick={() => setLines(lines.filter((_, k) => k !== i))}
              >
                ×
              </button>
            )}
          </div>
        ))}
      </div>
      <div className="mix-foot">
        <button type="button" className="small" onClick={addLine}>
          + Add another variety
        </button>
        {mixed && (
          <span>
            Batch total <b>{total}</b> plants
          </span>
        )}
      </div>
      {lines.some((l) => l.varietyId.startsWith('preset:')) && (
        <p className="note">New lettuce from the list is added to your varieties when you save. Change days and price in Setup.</p>
      )}
      <Field label="Sown on">
        <input type="date" value={sowDate} onChange={(e) => setSowDate(e.target.value)} />
      </Field>
      {sowDate && (
        <p className="note">
          Transplant around {formatDate(expectedTransplant(preview, first))}, harvest around{' '}
          {formatDate(expectedHarvest(preview, first))}
          {mixed && ' (first variety; each variety keeps its own ready date)'}.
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
