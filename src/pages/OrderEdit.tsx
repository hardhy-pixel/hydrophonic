import { useLiveQuery } from 'dexie-react-hooks'
import { useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { db, nextNo, type Customer, type Fulfilment, type Order, type Variety } from '../db'
import { ItemsEditor } from '../ItemsEditor'
import { fromDrafts, newDraft, toDrafts, type ItemDraft } from '../itemDrafts'
import { addDays, parseNum, todayISO } from '../logic'
import { isOpen, money, orderTotal } from '../orders'
import { useIsHelper } from '../sync'
import { Empty, ErrorText, Field } from '../ui'

const NEW_CUSTOMER = '__new__'

/** /orders/new (optionally ?customer=ID) and /orders/:id/edit */
export function OrderEdit() {
  const params = useParams()
  const editId = params.id
  const [search] = useSearchParams()
  const order = useLiveQuery(async () => (editId ? ((await db.orders.get(editId)) ?? null) : null), [editId])
  const customers = useLiveQuery(() => db.customers.toArray(), [])
  const varieties = useLiveQuery(() => db.varieties.toArray(), [])
  if (order === undefined || !customers || !varieties) return null

  const active = varieties.filter((v) => !v.archived)
  if (active.length === 0) {
    return (
      <div className="page">
        <h1>New order</h1>
        <Empty>
          Add a variety in <Link to="/setup">Setup</Link> first.
        </Empty>
      </div>
    )
  }
  if (editId && (!order || !isOpen(order))) {
    return (
      <div className="page">
        <Empty>
          This order can't be edited (it is delivered, cancelled or missing). <Link to="/orders">Back to orders</Link>
        </Empty>
      </div>
    )
  }
  const preset = search.get('customer') ?? undefined
  return (
    <div className="page">
      <p>
        <Link to={order ? `/orders/${order.id}` : '/orders'}>← Back</Link>
      </p>
      <h1>{order ? `Edit order #${order.no}` : 'New order'}</h1>
      <OrderForm
        initial={order ?? undefined}
        presetCustomerId={preset}
        customers={customers.filter((c) => !c.archived || c.id === order?.customerId)}
        varieties={active}
      />
    </div>
  )
}

function OrderForm({
  initial,
  presetCustomerId,
  customers,
  varieties,
}: {
  initial?: Order
  presetCustomerId?: string
  customers: Customer[]
  varieties: Variety[]
}) {
  const navigate = useNavigate()
  const helper = useIsHelper()
  const sorted = [...customers].sort((a, b) => a.name.localeCompare(b.name))
  const [customerId, setCustomerId] = useState<string>(
    initial?.customerId ?? presetCustomerId ?? sorted[0]?.id ?? NEW_CUSTOMER,
  )
  const [newName, setNewName] = useState('')
  const [newPhone, setNewPhone] = useState('')
  const [deliveryDate, setDeliveryDate] = useState(initial?.deliveryDate ?? addDays(todayISO(), 1))
  const [fulfilment, setFulfilment] = useState<Fulfilment>(initial?.fulfilment ?? 'delivery')
  const [drafts, setDrafts] = useState<ItemDraft[]>(initial ? toDrafts(initial.items) : [newDraft(varieties)])
  const [fee, setFee] = useState(initial?.deliveryFee ? String(initial.deliveryFee) : '')
  const [notes, setNotes] = useState(initial?.notes ?? '')
  const [error, setError] = useState('')

  const preview = fromDrafts(drafts, varieties)
  const previewTotal = typeof preview === 'string' ? undefined : orderTotal({ items: preview, deliveryFee: parseNum(fee) ?? 0 })

  async function save(e: FormEvent) {
    e.preventDefault()
    const items = fromDrafts(drafts, varieties)
    if (typeof items === 'string') return setError(items)
    const deliveryFee = fee.trim() === '' ? 0 : parseNum(fee)
    if (deliveryFee === undefined || deliveryFee < 0) return setError('Delivery fee must be a number.')
    if (!deliveryDate) return setError('Choose a date.')
    let cid = customerId
    if (cid === NEW_CUSTOMER) {
      if (!newName.trim()) return setError('Enter the new customer’s name.')
      cid = (await db.customers.add({
        name: newName.trim(),
        type: 'household',
        phone: newPhone.trim() || undefined,
        archived: false,
      }))!
    }
    const data = { customerId: cid, deliveryDate, fulfilment, items, deliveryFee, notes: notes.trim() || undefined }
    let id = initial?.id
    if (id) await db.orders.update(id, data)
    else id = await db.orders.add({ ...data, no: await nextNo('orders'), status: 'confirmed', createdAt: new Date().toISOString() })
    navigate(`/orders/${id}`, { replace: true })
  }

  return (
    <form className="card form" onSubmit={save}>
      <Field label="Customer">
        <select value={customerId} onChange={(e) => setCustomerId(e.target.value)}>
          {sorted.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
          <option value={NEW_CUSTOMER}>+ New household customer</option>
        </select>
      </Field>
      {customerId === NEW_CUSTOMER && (
        <div className="grid2">
          <Field label="Name">
            <input value={newName} onChange={(e) => setNewName(e.target.value)} autoFocus />
          </Field>
          <Field label="Phone" hint="Optional">
            <input type="tel" value={newPhone} onChange={(e) => setNewPhone(e.target.value)} />
          </Field>
        </div>
      )}
      <div className="grid2">
        <Field label="Date">
          <input type="date" value={deliveryDate} onChange={(e) => setDeliveryDate(e.target.value)} />
        </Field>
        <Field label="How">
          <select value={fulfilment} onChange={(e) => setFulfilment(e.target.value as Fulfilment)}>
            <option value="delivery">Delivery</option>
            <option value="pickup">Pickup</option>
          </select>
        </Field>
      </div>
      <ItemsEditor drafts={drafts} setDrafts={setDrafts} varieties={varieties} />
      <div className="grid2">
        {!helper && (
          <Field label="Delivery fee (MVR)" hint="Optional">
            <input inputMode="decimal" value={fee} onChange={(e) => setFee(e.target.value)} />
          </Field>
        )}
        <Field label="Notes" hint="Optional">
          <input value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
      </div>
      {previewTotal !== undefined && !helper && (
        <p>
          Total: <strong>{money(previewTotal)}</strong>
        </p>
      )}
      <ErrorText>{error}</ErrorText>
      <div className="buttons">
        <button type="submit" className="primary">
          {initial ? 'Save changes' : 'Save order'}
        </button>
        <button type="button" onClick={() => navigate(-1)}>
          Cancel
        </button>
      </div>
    </form>
  )
}
