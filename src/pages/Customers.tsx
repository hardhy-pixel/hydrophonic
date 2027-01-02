import { useLiveQuery } from 'dexie-react-hooks'
import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { db, type Customer, type CustomerType, type Fulfilment, type Variety } from '../db'
import { ItemsEditor } from '../ItemsEditor'
import { fromDrafts, newDraft, toDrafts, type ItemDraft } from '../itemDrafts'
import { todayISO } from '../logic'
import { CUSTOMER_TYPES } from '../labels'
import { allAccounts, money, WEEKDAYS } from '../orders'
import { useIsHelper } from '../sync'
import { Badge, Empty, ErrorText, Field } from '../ui'

export function Customers() {
  const customers = useLiveQuery(() => db.customers.toArray(), [])
  const varieties = useLiveQuery(() => db.varieties.toArray(), [])
  const accounts = useLiveQuery(allAccounts, [])
  // Helpers get no payments, so what a customer owes can't be worked out on their phone.
  const helper = useIsHelper()
  const [adding, setAdding] = useState(false)
  const navigate = useNavigate()
  if (!customers || !varieties || !accounts) return null

  const active = customers.filter((c) => !c.archived).sort((a, b) => a.name.localeCompare(b.name))
  const archived = customers.filter((c) => c.archived)

  return (
    <div className="page">
      <p>
        <Link to="/orders">← Orders</Link>
      </p>
      <div className="section-head">
        <h1>Customers</h1>
        {!adding && (
          <button className="primary" onClick={() => setAdding(true)}>
            + Add
          </button>
        )}
      </div>
      {adding && (
        <CustomerForm
          varieties={varieties}
          onDone={(id) => {
            setAdding(false)
            if (id) navigate(`/customers/${id}`)
          }}
        />
      )}
      {active.length === 0 && !adding && <Empty>No customers yet. Add your restaurants, hotels and households.</Empty>}
      <ul className="list">
        {active.map((c) => {
          const owed = accounts.get(c.id!)?.owed ?? 0
          return (
            <li key={c.id}>
              <Link className="row" to={`/customers/${c.id}`}>
                <span>
                  <strong>{c.name}</strong> <Badge>{CUSTOMER_TYPES.find((t) => t.value === c.type)?.label}</Badge>
                  {c.standing?.active && <small>Standing order every {WEEKDAYS[c.standing.weekday]}</small>}
                  {owed > 0 && !helper && <small className="bad-text">Owes {money(owed)}</small>}
                  {owed < 0 && !helper && <small className="ok-text">Credit {money(-owed)}</small>}
                </span>
              </Link>
            </li>
          )
        })}
      </ul>
      {archived.length > 0 && <p className="note">{archived.length} archived customer(s) hidden.</p>}
    </div>
  )
}

/** Add or edit a customer, including their standing weekly order. */
export function CustomerForm({
  initial,
  varieties,
  onDone,
}: {
  initial?: Customer
  varieties: Variety[]
  onDone: (id?: string) => void
}) {
  const activeVarieties = varieties.filter((v) => !v.archived || initial?.standing?.items.some((i) => i.varietyId === v.id))
  const [name, setName] = useState(initial?.name ?? '')
  const [type, setType] = useState<CustomerType>(initial?.type ?? 'restaurant')
  const [phone, setPhone] = useState(initial?.phone ?? '')
  const [address, setAddress] = useState(initial?.address ?? '')
  const [notes, setNotes] = useState(initial?.notes ?? '')
  const [standingOn, setStandingOn] = useState(initial?.standing?.active ?? false)
  const [weekday, setWeekday] = useState(initial?.standing?.weekday ?? 1)
  const [fulfilment, setFulfilment] = useState<Fulfilment>(initial?.standing?.fulfilment ?? 'delivery')
  const [drafts, setDrafts] = useState<ItemDraft[]>(
    initial?.standing?.items.length ? toDrafts(initial.standing.items) : activeVarieties.length ? [newDraft(activeVarieties)] : [],
  )
  const [error, setError] = useState('')

  async function save(e: FormEvent) {
    e.preventDefault()
    if (!name.trim()) return setError('Enter a name.')
    let standing = initial?.standing
    if (standingOn) {
      const items = fromDrafts(drafts, activeVarieties)
      if (typeof items === 'string') return setError(`Standing order: ${items}`)
      const changed = !standing || standing.weekday !== weekday
      standing = {
        weekday,
        items,
        fulfilment,
        active: true,
        // A new or moved standing order starts today, so it never creates orders in the past.
        startDate: changed ? todayISO() : standing!.startDate,
      }
    } else if (standing) {
      standing = { ...standing, active: false }
    }
    const data = {
      name: name.trim(),
      type,
      phone: phone.trim() || undefined,
      address: address.trim() || undefined,
      notes: notes.trim() || undefined,
      standing,
      archived: initial?.archived ?? false,
    }
    if (initial?.id) {
      await db.customers.update(initial.id, data)
      onDone(initial.id)
    } else {
      onDone(await db.customers.add(data))
    }
  }

  return (
    <form className="card form" onSubmit={save}>
      <Field label="Name">
        <input value={name} onChange={(e) => setName(e.target.value)} autoFocus />
      </Field>
      <div className="grid2">
        <Field label="Type">
          <select value={type} onChange={(e) => setType(e.target.value as CustomerType)}>
            {CUSTOMER_TYPES.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Phone" hint="With country code, for WhatsApp">
          <input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
        </Field>
      </div>
      <Field label="Address or delivery point" hint="Optional">
        <input value={address} onChange={(e) => setAddress(e.target.value)} />
      </Field>
      <Field label="Notes" hint="Optional">
        <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </Field>

      <label className="check">
        <input type="checkbox" checked={standingOn} onChange={(e) => setStandingOn(e.target.checked)} />
        Standing weekly order
      </label>
      {standingOn &&
        (activeVarieties.length === 0 ? (
          <Empty>
            Add a variety in <Link to="/setup">Setup</Link> first.
          </Empty>
        ) : (
          <div className="card form">
            <div className="grid2">
              <Field label="Every">
                <select value={weekday} onChange={(e) => setWeekday(Number(e.target.value))}>
                  {WEEKDAYS.map((d, i) => (
                    <option key={d} value={i}>
                      {d}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="How">
                <select value={fulfilment} onChange={(e) => setFulfilment(e.target.value as Fulfilment)}>
                  <option value="delivery">Delivery</option>
                  <option value="pickup">Pickup</option>
                </select>
              </Field>
            </div>
            <ItemsEditor drafts={drafts} setDrafts={setDrafts} varieties={activeVarieties} />
            <p className="note">Orders appear 7 days ahead. You can change any week's quantities on the order itself.</p>
          </div>
        ))}

      <ErrorText>{error}</ErrorText>
      <div className="buttons">
        <button type="submit" className="primary">
          Save
        </button>
        <button type="button" onClick={() => onDone()}>
          Cancel
        </button>
        {initial?.id && (
          <button
            type="button"
            className="quiet"
            onClick={async () => {
              await db.customers.update(initial.id!, { archived: !initial.archived })
              onDone(initial.id)
            }}
          >
            {initial.archived ? 'Restore' : 'Archive'}
          </button>
        )}
      </div>
    </form>
  )
}
