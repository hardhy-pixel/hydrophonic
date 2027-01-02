import { useLiveQuery } from 'dexie-react-hooks'
import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { LETTUCE_PRESETS } from '../lettuce'
import { money } from '../orders'
import {
  costPerHead,
  headWeight,
  kgPrice,
  SMALL_SHARE,
  smallPrice,
  suggestedKg,
  suggestedSmall,
  TYPICAL_HEAD_G,
} from '../pricing'
import { db, type FarmSettings, type GrowSystem, type Reservoir, type SystemType, type Variety, type VarietyType } from '../db'
import { hourLabel, useReadingDueHour } from '../hooks'
import { MAX_WATER_TEMP_C, maxWaterTemp, parseNum } from '../logic'
import { useIsHelper } from '../sync'
import { Badge, Empty, ErrorText, Field, Section } from '../ui'

type Editing<T> = T | 'new' | null

const VARIETY_TYPES: { value: VarietyType; label: string }[] = [
  { value: 'butterhead', label: 'Butterhead' },
  { value: 'romaine', label: 'Romaine' },
  { value: 'oakleaf', label: 'Oakleaf' },
  { value: 'lollo', label: 'Lollo' },
  { value: 'other', label: 'Other' },
]

const SYSTEM_TYPES: { value: SystemType; label: string }[] = [
  { value: 'nft', label: 'NFT channels' },
  { value: 'dwc', label: 'Deep-water rafts (DWC)' },
  { value: 'tower', label: 'Towers' },
  { value: 'kratky', label: 'Kratky' },
  { value: 'other', label: 'Other' },
]

export function Setup() {
  return (
    <div className="page">
      <h1>Setup</h1>
      <p className="lead">Add these once. Batches and readings use them.</p>
      <p>
        <Link className="button" to="/cloud">
          Cloud sync and helpers →
        </Link>
      </p>
      <FarmSettingsSection />
      <InvoiceDetails />
      <Varieties />
      <Reservoirs />
      <Systems />
    </div>
  )
}

// ---------------- Varieties ----------------

function Varieties() {
  const items = useLiveQuery(() => db.varieties.toArray(), [])
  const helper = useIsHelper()
  const [editing, setEditing] = useState<Editing<Variety>>(null)
  return (
    <Section
      title="Varieties"
      action={editing === null && <button onClick={() => setEditing('new')}>+ Add</button>}
    >
      {editing !== null && (
        <VarietyForm initial={editing === 'new' ? undefined : editing} onDone={() => setEditing(null)} />
      )}
      {items?.length === 0 && editing === null && <Empty>No varieties yet. Add the lettuce you grow.</Empty>}
      <ul className="list">
        {items?.map((v) => (
          <li key={v.id}>
            <button className="row" onClick={() => setEditing(v)}>
              <span>
                <strong>{v.name}</strong> {v.archived && <Badge>archived</Badge>}
                <small>
                  {v.daysToTransplant} d to transplant · {v.daysToHarvest} d to harvest
                  {v.pricePerHead > 0 &&
                    !helper &&
                    ` · ${money(v.pricePerHead)} a head · small ${money(smallPrice(v))} · ${money(kgPrice(v))} a kg`}
                </small>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </Section>
  )
}

function VarietyForm({ initial, onDone }: { initial?: Variety; onDone: () => void }) {
  // Helpers don't see or change prices; a variety they add starts at the farm's usual price.
  const helper = useIsHelper()
  const [name, setName] = useState(initial?.name ?? '')
  const [type, setType] = useState<VarietyType>(initial?.type ?? 'butterhead')
  const [toTransplant, setToTransplant] = useState(String(initial?.daysToTransplant ?? 14))
  const [toHarvest, setToHarvest] = useState(String(initial?.daysToHarvest ?? 35))
  const [price, setPrice] = useState(initial?.pricePerHead ? String(initial.pricePerHead) : '')
  const [small, setSmall] = useState(initial?.priceSmall !== undefined ? String(initial.priceSmall) : '')
  const [perKg, setPerKg] = useState(initial?.pricePerKg !== undefined ? String(initial.pricePerKg) : '')
  const [weight, setWeight] = useState(initial?.headWeightG !== undefined ? String(initial.headWeightG) : '')
  const [error, setError] = useState('')
  const cost = useLiveQuery(costPerHead, [])

  // Suggestions follow what is typed: the normal price, and the head weight (or the type's usual one).
  const draft: Variety = {
    name,
    type,
    daysToTransplant: 0,
    daysToHarvest: 0,
    pricePerHead: parseNum(price) ?? 0,
    headWeightG: parseNum(weight) || undefined,
    archived: false,
  }
  const grams = headWeight(draft)
  const sugSmall = suggestedSmall(draft)
  const sugKg = suggestedKg(draft)

  // Picking a common lettuce from the list fills in its type and typical days.
  function pickName(value: string) {
    setName(value)
    const p = LETTUCE_PRESETS.find((x) => x.name === value)
    if (p && !initial) {
      setType(p.type)
      setToTransplant(String(p.daysToTransplant))
      setToHarvest(String(p.daysToHarvest))
    }
  }

  async function save(e: FormEvent) {
    e.preventDefault()
    const daysToTransplant = parseNum(toTransplant)
    const daysToHarvest = parseNum(toHarvest)
    if (!name.trim()) return setError('Enter a name.')
    if (daysToTransplant === undefined || daysToTransplant < 0) return setError('Enter days to transplant (0 or more).')
    if (daysToHarvest === undefined || daysToHarvest <= 0) return setError('Enter days until ready to sell (more than 0).')
    const optional = (text: string, label: string) => {
      if (text.trim() === '') return { ok: true as const, value: undefined }
      const n = parseNum(text)
      return n === undefined || n < 0 ? { ok: false as const, label } : { ok: true as const, value: n }
    }
    const sm = optional(small, 'small head price')
    const kg = optional(perKg, 'price per kg')
    const wt = optional(weight, 'head weight')
    for (const x of [sm, kg, wt]) if (!x.ok) return setError(`Enter a number for the ${x.label}, or leave it empty.`)
    if (wt.value !== undefined && (wt.value < 30 || wt.value > 2000)) return setError('Head weight should be between 30 and 2000 g.')
    const data = {
      priceSmall: sm.value,
      pricePerKg: kg.value,
      headWeightG: wt.value,
      name: name.trim(),
      type,
      daysToTransplant: Math.round(daysToTransplant),
      daysToHarvest: Math.round(daysToHarvest),
      pricePerHead: parseNum(price) ?? 0,
      archived: initial?.archived ?? false,
    }
    if (helper && !initial) {
      const prices = (await db.varieties.toArray()).map((x) => x.pricePerHead).filter((p) => p > 0).sort((a, b) => a - b)
      data.pricePerHead = prices[Math.floor(prices.length / 2)] ?? 0
    }
    if (initial?.id) await db.varieties.update(initial.id, data)
    else await db.varieties.add(data)
    onDone()
  }

  return (
    <form className="card form" onSubmit={save}>
      <Field label="Name">
        <input
          value={name}
          onChange={(e) => pickName(e.target.value)}
          placeholder="e.g. Green butterhead"
          list="lettuce-presets"
          autoFocus
        />
        <datalist id="lettuce-presets">
          {LETTUCE_PRESETS.map((p) => (
            <option key={p.key} value={p.name} />
          ))}
        </datalist>
      </Field>
      <Field label="Type">
        <select value={type} onChange={(e) => setType(e.target.value as VarietyType)}>
          {VARIETY_TYPES.map((t) => (
            <option key={t.value} value={t.value}>
              {t.label}
            </option>
          ))}
        </select>
      </Field>
      <div className="grid2">
        <Field label="Days sow → transplant">
          <input inputMode="numeric" value={toTransplant} onChange={(e) => setToTransplant(e.target.value)} />
        </Field>
        <Field label="Days transplant → ready to sell">
          <input inputMode="numeric" value={toHarvest} onChange={(e) => setToHarvest(e.target.value)} />
        </Field>
      </div>
      {!helper && (
        <div className="price-box">
          <div className="price-box-head">
            <strong>Prices</strong>
            <small>Used to start orders and quick sales; you can change any sale.</small>
          </div>
          <div className="grid2">
            <Field label="Normal head (MVR)">
              <input inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} />
            </Field>
            <Field label="Average head weight (g)" hint={`Weigh a few heads. Empty = about ${TYPICAL_HEAD_G[type]} g for this type.`}>
              <input
                inputMode="numeric"
                value={weight}
                placeholder={String(TYPICAL_HEAD_G[type])}
                onChange={(e) => setWeight(e.target.value)}
              />
            </Field>
            <PriceField
              label="Small head (MVR)"
              value={small}
              onChange={setSmall}
              suggested={sugSmall}
              why={`A small head is about ${Math.round(SMALL_SHARE * 100)}% of a normal one (≈ ${Math.round(grams * SMALL_SHARE)} g).`}
            />
            <PriceField
              label="Per kg (MVR)"
              value={perKg}
              onChange={setPerKg}
              suggested={sugKg}
              why={`${Math.round((1000 / grams) * 10) / 10} heads of ${grams} g make 1 kg, so a kg earns the same as selling heads.`}
            />
          </div>
          {cost !== undefined && (
            <p className={`note${draft.pricePerHead > 0 && draft.pricePerHead < cost ? ' cost-warn' : ''}`}>
              Your costs so far: about {money(cost)} per head ({money((cost * 1000) / grams)} per kg), from all expenses
              ÷ all heads cut.
              {draft.pricePerHead > 0 && draft.pricePerHead < cost && ' The normal price is below that.'}
            </p>
          )}
        </div>
      )}
      <ErrorText>{error}</ErrorText>
      <FormButtons
        onCancel={onDone}
        archived={initial?.id ? initial.archived : undefined}
        onToggleArchive={async () => {
          await db.varieties.update(initial!.id!, { archived: !initial!.archived })
          onDone()
        }}
      />
    </form>
  )
}

/** An optional price with the suggested one shown, and a button to use it. */
function PriceField({
  label,
  value,
  onChange,
  suggested,
  why,
}: {
  label: string
  value: string
  onChange: (v: string) => void
  suggested: number
  why: string
}) {
  const using = value.trim() === ''
  return (
    <Field label={label}>
      <input inputMode="decimal" value={value} placeholder={suggested ? String(suggested) : ''} onChange={(e) => onChange(e.target.value)} />
      {suggested > 0 && (
        <span className="suggest">
          <span>
            Suggested <b>{money(suggested)}</b>
            {using && ' (used while empty)'}
          </span>
          {!using && Number(value) !== suggested && (
            <button type="button" className="small" onClick={() => onChange(String(suggested))}>
              Use
            </button>
          )}
          <small>{why}</small>
        </span>
      )}
    </Field>
  )
}

// ---------------- Reservoirs ----------------

function Reservoirs() {
  const items = useLiveQuery(() => db.reservoirs.toArray(), [])
  const [editing, setEditing] = useState<Editing<Reservoir>>(null)
  return (
    <Section
      title="Reservoirs"
      action={editing === null && <button onClick={() => setEditing('new')}>+ Add</button>}
    >
      {editing !== null && (
        <ReservoirForm initial={editing === 'new' ? undefined : editing} onDone={() => setEditing(null)} />
      )}
      {items?.length === 0 && editing === null && <Empty>No reservoirs yet. Add each nutrient tank.</Empty>}
      <ul className="list">
        {items?.map((r) => (
          <li key={r.id}>
            <button className="row" onClick={() => setEditing(r)}>
              <span>
                <strong>{r.name}</strong> {r.archived && <Badge>archived</Badge>}
                <small>
                  {r.volumeL} L · pH {r.phMin}–{r.phMax} · EC {r.ecMin}–{r.ecMax} · water ≤ {maxWaterTemp(r)} °C · change every{' '}
                  {r.changeEveryDays} d
                </small>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </Section>
  )
}

function ReservoirForm({ initial, onDone }: { initial?: Reservoir; onDone: () => void }) {
  const [name, setName] = useState(initial?.name ?? '')
  const [volume, setVolume] = useState(initial ? String(initial.volumeL) : '')
  const [phMin, setPhMin] = useState(String(initial?.phMin ?? 5.5))
  const [phMax, setPhMax] = useState(String(initial?.phMax ?? 6.5))
  const [ecMin, setEcMin] = useState(String(initial?.ecMin ?? 0.8))
  const [ecMax, setEcMax] = useState(String(initial?.ecMax ?? 1.8))
  const [maxTemp, setMaxTemp] = useState(String(initial ? maxWaterTemp(initial) : MAX_WATER_TEMP_C))
  const [change, setChange] = useState(String(initial?.changeEveryDays ?? 14))
  const [error, setError] = useState('')

  async function save(e: FormEvent) {
    e.preventDefault()
    const v = {
      volumeL: parseNum(volume),
      phMin: parseNum(phMin),
      phMax: parseNum(phMax),
      ecMin: parseNum(ecMin),
      ecMax: parseNum(ecMax),
      maxTempC: parseNum(maxTemp),
      changeEveryDays: parseNum(change),
    }
    if (!name.trim()) return setError('Enter a name.')
    if (v.volumeL === undefined || v.volumeL <= 0) return setError('Enter the volume in litres.')
    if (v.phMin === undefined || v.phMax === undefined || v.phMin >= v.phMax) return setError('pH range: min must be below max.')
    if (v.ecMin === undefined || v.ecMax === undefined || v.ecMin >= v.ecMax) return setError('EC range: min must be below max.')
    if (v.maxTempC === undefined || v.maxTempC < 10 || v.maxTempC > 40) return setError('Max water temperature: enter a number from 10 to 40 °C.')
    if (v.changeEveryDays === undefined || v.changeEveryDays <= 0) return setError('Enter how often the reservoir is changed.')
    const data = {
      name: name.trim(),
      volumeL: v.volumeL,
      phMin: v.phMin,
      phMax: v.phMax,
      ecMin: v.ecMin,
      ecMax: v.ecMax,
      maxTempC: v.maxTempC,
      changeEveryDays: Math.round(v.changeEveryDays),
      archived: initial?.archived ?? false,
    }
    if (initial?.id) await db.reservoirs.update(initial.id, data)
    else await db.reservoirs.add(data)
    onDone()
  }

  return (
    <form className="card form" onSubmit={save}>
      <Field label="Name">
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Tank A" autoFocus />
      </Field>
      <Field label="Volume (litres)">
        <input inputMode="decimal" value={volume} onChange={(e) => setVolume(e.target.value)} />
      </Field>
      <div className="grid2">
        <Field label="pH min">
          <input inputMode="decimal" value={phMin} onChange={(e) => setPhMin(e.target.value)} />
        </Field>
        <Field label="pH max">
          <input inputMode="decimal" value={phMax} onChange={(e) => setPhMax(e.target.value)} />
        </Field>
        <Field label="EC min (mS/cm)">
          <input inputMode="decimal" value={ecMin} onChange={(e) => setEcMin(e.target.value)} />
        </Field>
        <Field label="EC max (mS/cm)">
          <input inputMode="decimal" value={ecMax} onChange={(e) => setEcMax(e.target.value)} />
        </Field>
      </div>
      <Field label="Max water temperature (°C)" hint={`Warmer water is flagged as a root rot risk. ${MAX_WATER_TEMP_C} °C is the usual limit for lettuce.`}>
        <input inputMode="decimal" value={maxTemp} onChange={(e) => setMaxTemp(e.target.value)} />
      </Field>
      <Field label="Full change every (days)">
        <input inputMode="numeric" value={change} onChange={(e) => setChange(e.target.value)} />
      </Field>
      <ErrorText>{error}</ErrorText>
      <FormButtons
        onCancel={onDone}
        archived={initial?.id ? initial.archived : undefined}
        onToggleArchive={async () => {
          await db.reservoirs.update(initial!.id!, { archived: !initial!.archived })
          onDone()
        }}
      />
    </form>
  )
}

// ---------------- Systems ----------------

function Systems() {
  const items = useLiveQuery(() => db.systems.toArray(), [])
  const reservoirs = useLiveQuery(() => db.reservoirs.toArray(), [])
  const [editing, setEditing] = useState<Editing<GrowSystem>>(null)
  const resName = (id: string) => reservoirs?.find((r) => r.id === id)?.name ?? '?'
  const noReservoirs = reservoirs !== undefined && reservoirs.filter((r) => !r.archived).length === 0
  return (
    <Section
      title="Growing systems"
      action={editing === null && !noReservoirs && <button onClick={() => setEditing('new')}>+ Add</button>}
    >
      {noReservoirs && <Empty>Add a reservoir first; each system draws from one.</Empty>}
      {editing !== null && reservoirs && (
        <SystemForm
          initial={editing === 'new' ? undefined : editing}
          reservoirs={reservoirs}
          onDone={() => setEditing(null)}
        />
      )}
      {items?.length === 0 && editing === null && !noReservoirs && (
        <Empty>No systems yet. Add your channels, rafts or towers.</Empty>
      )}
      <ul className="list">
        {items?.map((s) => (
          <li key={s.id}>
            <button className="row" onClick={() => setEditing(s)}>
              <span>
                <strong>{s.name}</strong> {s.archived && <Badge>archived</Badge>}
                <small>
                  {SYSTEM_TYPES.find((t) => t.value === s.type)?.label} · {s.plantSites} plant sites · {resName(s.reservoirId)}
                </small>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </Section>
  )
}

function SystemForm({
  initial,
  reservoirs,
  onDone,
}: {
  initial?: GrowSystem
  reservoirs: Reservoir[]
  onDone: () => void
}) {
  const active = reservoirs.filter((r) => !r.archived || r.id === initial?.reservoirId)
  const [name, setName] = useState(initial?.name ?? '')
  const [type, setType] = useState<SystemType>(initial?.type ?? 'nft')
  const [sites, setSites] = useState(initial ? String(initial.plantSites) : '')
  const [reservoirId, setReservoirId] = useState(initial?.reservoirId ?? active[0]?.id ?? '')
  const [error, setError] = useState('')

  async function save(e: FormEvent) {
    e.preventDefault()
    const plantSites = parseNum(sites)
    if (!name.trim()) return setError('Enter a name.')
    if (plantSites === undefined || plantSites <= 0) return setError('Enter the number of plant sites.')
    if (!reservoirId) return setError('Choose a reservoir.')
    const data = { name: name.trim(), type, plantSites: Math.round(plantSites), reservoirId, archived: initial?.archived ?? false }
    if (initial?.id) await db.systems.update(initial.id, data)
    else await db.systems.add(data)
    onDone()
  }

  return (
    <form className="card form" onSubmit={save}>
      <Field label="Name">
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. NFT table 1" autoFocus />
      </Field>
      <Field label="Type">
        <select value={type} onChange={(e) => setType(e.target.value as SystemType)}>
          {SYSTEM_TYPES.map((t) => (
            <option key={t.value} value={t.value}>
              {t.label}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Plant sites">
        <input inputMode="numeric" value={sites} onChange={(e) => setSites(e.target.value)} />
      </Field>
      <Field label="Reservoir">
        <select value={reservoirId} onChange={(e) => setReservoirId(e.target.value)}>
          {active.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name}
            </option>
          ))}
        </select>
      </Field>
      <ErrorText>{error}</ErrorText>
      <FormButtons
        onCancel={onDone}
        archived={initial?.id ? initial.archived : undefined}
        onToggleArchive={async () => {
          await db.systems.update(initial!.id!, { archived: !initial!.archived })
          onDone()
        }}
      />
    </form>
  )
}

function FormButtons({
  onCancel,
  archived,
  onToggleArchive,
}: {
  onCancel: () => void
  archived?: boolean // undefined = new item, no archive button
  onToggleArchive: () => void
}) {
  return (
    <div className="buttons">
      <button type="submit" className="primary">
        Save
      </button>
      <button type="button" onClick={onCancel}>
        Cancel
      </button>
      {archived !== undefined && (
        <button type="button" className="quiet" onClick={onToggleArchive}>
          {archived ? 'Restore' : 'Archive'}
        </button>
      )}
    </div>
  )
}

/** What invoices show at the top and bottom. Shared by the farm; only owners can change it. */
function InvoiceDetails() {
  const helper = useIsHelper()
  const settings = useLiveQuery(async () => (await db.settings.get('farm')) ?? null, [])
  if (settings === undefined) return null
  return <InvoiceDetailsForm key={settings?.updatedAt ?? 0} initial={settings ?? undefined} readOnly={helper} />
}

function InvoiceDetailsForm({ initial, readOnly }: { initial?: FarmSettings; readOnly: boolean }) {
  const [name, setName] = useState(initial?.invoiceName ?? '')
  const [phone, setPhone] = useState(initial?.invoicePhone ?? '')
  const [address, setAddress] = useState(initial?.invoiceAddress ?? '')
  const [note, setNote] = useState(initial?.invoiceNote ?? '')
  const [saved, setSaved] = useState(false)

  async function save(e: FormEvent) {
    e.preventDefault()
    const cur = await db.settings.get('farm')
    const clean = (t: string) => t.trim() || undefined
    await db.settings.put({
      ...cur,
      id: 'farm',
      invoiceName: clean(name),
      invoicePhone: clean(phone),
      invoiceAddress: clean(address),
      invoiceNote: clean(note),
    })
    setSaved(true)
    setTimeout(() => setSaved(false), 2000)
  }

  return (
    <Section title="Invoice details">
      <form className="card form" onSubmit={save}>
        <p className="note">Printed on every invoice. Open an order and tap Invoice to make one.</p>
        <div className="grid2">
          <Field label="Business name" hint="Empty = your farm’s name">
            <input value={name} disabled={readOnly} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label="Phone">
            <input inputMode="tel" value={phone} disabled={readOnly} onChange={(e) => setPhone(e.target.value)} />
          </Field>
        </div>
        <Field label="Address">
          <input value={address} disabled={readOnly} onChange={(e) => setAddress(e.target.value)} />
        </Field>
        <Field label="Note at the bottom" hint="e.g. bank account for transfers, or a thank-you">
          <textarea rows={2} value={note} disabled={readOnly} onChange={(e) => setNote(e.target.value)} />
        </Field>
        {readOnly ? (
          <p className="note">Set by the farm owner.</p>
        ) : (
          <div className="buttons">
            <button type="submit" className="primary">
              Save
            </button>
            {saved && <strong className="ok-text">Saved.</strong>}
          </div>
        )}
      </form>
    </Section>
  )
}

/** Farm-wide settings, shared by every device on the farm. Only owners can change them. */
function FarmSettingsSection() {
  const helper = useIsHelper()
  const dueHour = useReadingDueHour()
  const [saved, setSaved] = useState(false)

  async function save(hour: number) {
    const cur = await db.settings.get('farm')
    await db.settings.put({ ...cur, id: 'farm', readingDueHour: hour })
    setSaved(true)
    setTimeout(() => setSaved(false), 2000)
  }

  return (
    <Section title="Farm settings">
      <Field label="Tank readings are due by">
        <select value={dueHour} disabled={helper} onChange={(e) => void save(Number(e.target.value))}>
          {Array.from({ length: 18 }, (_, i) => i + 5).map((h) => (
            <option key={h} value={h}>
              {hourLabel(h)}
            </option>
          ))}
        </select>
      </Field>
      <p className="note">
        {helper
          ? 'Set by the farm owner.'
          : 'A tank with no reading by this time shows in red on Today and in the bell. Applies to everyone on the farm.'}
        {saved && <strong className="ok-text"> Saved.</strong>}
      </p>
    </Section>
  )
}
