import { useLiveQuery } from 'dexie-react-hooks'
import { useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router-dom'
import { db, type PayMethod } from '../db'
import { formatDate, parseNum, todayISO } from '../logic'
import { CUSTOMER_TYPES, PAY_LABEL, PAY_TONE, STATUS_LABEL } from '../labels'
import { account, money, orderTotal, payStatus, reminderText, WEEKDAYS, whatsappLink } from '../orders'
import { Badge, Empty, ErrorText, Field, Section } from '../ui'
import { itemText } from '../pricing'
import { useIsHelper } from '../sync'
import { CustomerForm } from './Customers'

export function CustomerDetail() {
  const helper = useIsHelper()
  const id = useParams().id!
  const customer = useLiveQuery(() => db.customers.get(id), [id])
  const varieties = useLiveQuery(() => db.varieties.toArray(), [])
  const orders = useLiveQuery(() => db.orders.where('customerId').equals(id).toArray(), [id])
  const payments = useLiveQuery(() => db.payments.where('customerId').equals(id).toArray(), [id])
  const [editing, setEditing] = useState(false)
  if (!customer || !varieties || !orders || !payments) return null

  const acct = account(orders, payments)
  const vName = (vid: string) => varieties.find((v) => v.id === vid)?.name ?? '?'
  const sorted = [...orders].sort((a, b) => b.deliveryDate.localeCompare(a.deliveryDate))

  return (
    <div className="page">
      <p>
        <Link to="/customers">← Customers</Link>
      </p>
      <h1>
        {customer.name} <Badge>{CUSTOMER_TYPES.find((t) => t.value === customer.type)?.label}</Badge>
        {customer.archived && <Badge>archived</Badge>}
      </h1>
      {editing ? (
        <CustomerForm initial={customer} varieties={varieties} onDone={() => setEditing(false)} />
      ) : (
        <>
          <dl className="facts">
            {customer.phone && (
              <>
                <dt>Phone</dt>
                <dd>
                  <a href={`tel:${customer.phone}`}>{customer.phone}</a>
                </dd>
              </>
            )}
            {customer.address && (
              <>
                <dt>Address</dt>
                <dd>{customer.address}</dd>
              </>
            )}
            <dt>Standing order</dt>
            <dd>
              {customer.standing?.active
                ? `Every ${WEEKDAYS[customer.standing.weekday]} (${customer.standing.fulfilment}): ${customer.standing.items
                    .map((i) => itemText(i, vName(i.varietyId)))
                    .join(', ')}`
                : 'None'}
            </dd>
          </dl>
          {customer.notes && <p className="note">{customer.notes}</p>}
          <div className="buttons">
            <Link className="button primary" to={`/orders/new?customer=${id}`}>
              + New order
            </Link>
            <button onClick={() => setEditing(true)}>Edit</button>
          </div>
        </>
      )}

      {!helper && (
      <Section title="Account">
        <p>
          {acct.owed > 0 ? (
            <strong className="bad-text">Owes {money(acct.owed)}</strong>
          ) : acct.owed < 0 ? (
            <strong className="ok-text">Credit {money(-acct.owed)}</strong>
          ) : (
            <strong>Nothing owed</strong>
          )}
        </p>
        {acct.owed > 0 && (
          <p>
            <a className="button" href={whatsappLink(customer.phone, reminderText(customer, acct.owed))} target="_blank" rel="noreferrer">
              Send reminder on WhatsApp
            </a>
          </p>
        )}
        <PaymentForm customerId={id} suggested={acct.owed > 0 ? acct.owed : undefined} />
        <ul className="list">
          {[...payments]
            .sort((a, b) => b.date.localeCompare(a.date))
            .map((p) => (
              <li key={p.id} className="row static">
                <span>
                  <strong>Paid {money(p.amount)}</strong>
                  <small>
                    {formatDate(p.date)} · {p.method}
                    {p.note && ` · ${p.note}`}
                  </small>
                </span>
              </li>
            ))}
        </ul>
      </Section>
      )}

      <Section title="Orders">
        {sorted.length === 0 && <Empty>No orders yet.</Empty>}
        <ul className="list">
          {sorted.map((o) => {
            const ps = o.status === 'delivered' ? payStatus(o, acct) : undefined
            return (
              <li key={o.id}>
                <Link className="row" to={`/orders/${o.id}`}>
                  <span>
                    <strong>
                      #{o.no} · {formatDate(o.deliveryDate)}
                      {!helper && ` · ${money(orderTotal(o))}`}
                    </strong>{' '}
                    <Badge tone={o.status === 'cancelled' ? 'muted' : 'info'}>{STATUS_LABEL[o.status]}</Badge>{' '}
                    {ps && !helper && <Badge tone={PAY_TONE[ps]}>{PAY_LABEL[ps]}</Badge>}
                  </span>
                </Link>
              </li>
            )
          })}
        </ul>
      </Section>
    </div>
  )
}

function PaymentForm({ customerId, suggested }: { customerId: string; suggested?: number }) {
  const [amount, setAmount] = useState('')
  const [method, setMethod] = useState<PayMethod>('cash')
  const [date, setDate] = useState(todayISO())
  const [note, setNote] = useState('')
  const [error, setError] = useState('')

  async function save(e: FormEvent) {
    e.preventDefault()
    const n = parseNum(amount)
    if (n === undefined || n <= 0) return setError('Enter the amount received.')
    await db.payments.add({ customerId, amount: Math.round(n * 100) / 100, method, date, note: note.trim() || undefined })
    setAmount('')
    setNote('')
    setError('')
  }

  return (
    <form className="card form" onSubmit={save}>
      <h2>Record a payment</h2>
      <div className="grid2">
        <Field label="Amount (MVR)">
          <input
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder={suggested ? String(suggested) : ''}
          />
        </Field>
        <Field label="Method">
          <select value={method} onChange={(e) => setMethod(e.target.value as PayMethod)}>
            <option value="cash">Cash</option>
            <option value="transfer">Bank transfer</option>
            <option value="other">Other</option>
          </select>
        </Field>
      </div>
      <div className="grid2">
        <Field label="Date">
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field label="Note" hint="Optional">
          <input value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </div>
      {suggested !== undefined && (
        <button type="button" className="quiet" onClick={() => setAmount(String(suggested))}>
          Fill full balance ({money(suggested)})
        </button>
      )}
      <p className="note">Payments cover the oldest delivered orders first.</p>
      <ErrorText>{error}</ErrorText>
      <div className="buttons">
        <button type="submit" className="primary">
          Save payment
        </button>
      </div>
    </form>
  )
}
