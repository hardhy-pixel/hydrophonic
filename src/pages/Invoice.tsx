import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { db, type Customer, type Order, type OrderItem } from '../db'
import { LeafMark } from '../Logo'
import { account, amount, money, orderTotal, WALK_IN_ID, whatsappLink } from '../orders'
import { GRADE_LABEL } from '../pricing'
import { useIsHelper, useSyncState } from '../sync'
import { Empty } from '../ui'

/** INV-0012 from order #12. */
const invoiceNo = (o: Order) => `INV-${String(o.no ?? 0).padStart(4, '0')}`

/** A quick sale keeps the buyer typed at the till in its notes ("Quick sale · Ali"). */
function defaultBillTo(order: Order, customer: Customer): string {
  if (customer.id === WALK_IN_ID) return order.notes?.startsWith('Quick sale · ') ? order.notes.slice(13) : ''
  return customer.name
}

const lineName = (i: OrderItem, name: string) => `${name}${i.grade === 'B' ? ` (${GRADE_LABEL.B.toLowerCase()})` : ''}`

/** Invoices carry the full date: 25 December 2026. */
const longDate = (iso: string) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })

/** A printable invoice for one order. Print it, save it as PDF, or send it on WhatsApp. */
export function Invoice() {
  const id = useParams().id!
  const helper = useIsHelper()
  const farmName = useSyncState().link?.farmName
  const order = useLiveQuery(async () => (await db.orders.get(id)) ?? null, [id])
  const customer = useLiveQuery(async () => (order ? db.customers.get(order.customerId) : undefined), [order?.customerId])
  const varieties = useLiveQuery(() => db.varieties.toArray(), [])
  const settings = useLiveQuery(async () => (await db.settings.get('farm')) ?? null, [])
  const paid = useLiveQuery(async () => {
    if (!order || helper) return undefined
    const [orders, payments] = await Promise.all([
      db.orders.where('customerId').equals(order.customerId).toArray(),
      db.payments.where('customerId').equals(order.customerId).toArray(),
    ])
    return account(orders, payments).paidByOrder.get(order.id!) ?? 0
  }, [order, helper])
  const [billTo, setBillTo] = useState<string | null>(null)

  if (order === null) {
    return (
      <div className="page">
        <Empty>
          Order not found. <Link to="/orders">Back to orders</Link>
        </Empty>
      </div>
    )
  }
  if (!order || !customer || !varieties || settings === undefined) return null

  const vName = (vid: string) => varieties.find((v) => v.id === vid)?.name ?? '?'
  const seller = settings?.invoiceName || farmName || 'Leafy Grow'
  const to = billTo ?? defaultBillTo(order, customer)
  const walkIn = customer.id === WALK_IN_ID
  const date = order.deliveredAt ? order.deliveredAt.slice(0, 10) : order.deliveryDate
  const subtotal = order.items.reduce((s, i) => s + i.qty * i.price, 0)
  const total = orderTotal(order)
  const delivered = order.status === 'delivered'
  const showPaid = delivered && paid !== undefined
  const due = showPaid ? Math.max(0, Math.round((total - paid) * 100) / 100) : total

  // Delivery status for the bottom of the bill.
  const pickup = order.fulfilment === 'pickup'
  const place = !pickup && !walkIn && customer.address ? customer.address : undefined
  const time = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
  const delivery: { tone: 'ok' | 'wait' | 'off'; title: string; detail?: string } =
    order.status === 'cancelled'
      ? { tone: 'off', title: 'Order cancelled' }
      : delivered
        ? {
            tone: 'ok',
            title: pickup ? 'Picked up' : 'Delivered',
            detail: [
              order.deliveredAt ? `${longDate(order.deliveredAt.slice(0, 10))} at ${time(order.deliveredAt)}` : longDate(date),
              place && `to ${place}`,
            ]
              .filter(Boolean)
              .join(' · '),
          }
        : {
            tone: 'wait',
            title: `${pickup ? 'Pickup' : 'Delivery'} ${order.status === 'packed' ? 'packed and ready' : 'scheduled'}`,
            detail: [`${pickup ? 'Collect on' : 'Arriving'} ${longDate(order.deliveryDate)}`, place && `to ${place}`]
              .filter(Boolean)
              .join(' · '),
          }

  const text = [
    `${seller} — Invoice ${invoiceNo(order)}`,
    `Date: ${longDate(date)}`,
    to && `To: ${to}`,
    '',
    ...order.items.map(
      (i) =>
        `${i.unit === 'kg' ? `${i.qty} kg` : `${i.qty} ×`} ${lineName(i, vName(i.varietyId))} @ ${amount(i.price)}${i.unit === 'kg' ? '/kg' : ''} = ${amount(i.qty * i.price)}`,
    ),
    order.deliveryFee > 0 && `Delivery: ${amount(order.deliveryFee)}`,
    `Total: ${money(total)}`,
    `${delivery.title}${delivery.detail ? ` · ${delivery.detail}` : ''}`,
    showPaid && (due > 0 ? `Balance due: ${money(due)}` : 'Paid in full. Thank you!'),
    settings?.invoiceNote,
  ]
    .filter((x) => x !== false && x !== undefined && x !== null)
    .join('\n')

  return (
    <div className="page invoice-page">
      <div className="invoice-tools no-print">
        <Link to={`/orders/${order.id}`}>← Order #{order.no}</Link>
        <label className="field">
          <span className="field-label">Bill to</span>
          <input
            value={to}
            placeholder={walkIn ? 'Buyer’s name (optional)' : 'Customer'}
            onChange={(e) => setBillTo(e.target.value)}
          />
        </label>
        <div className="buttons">
          <button type="button" className="primary" onClick={() => window.print()}>
            Print / Save PDF
          </button>
          <a className="button" href={whatsappLink(walkIn ? undefined : customer.phone, text)} target="_blank" rel="noreferrer">
            Send on WhatsApp
          </a>
        </div>
        {!settings?.invoicePhone && !settings?.invoiceAddress && (
          <p className="note">
            Add your phone, address and bank details in <Link to="/setup">Setup → Invoice details</Link>.
          </p>
        )}
      </div>

      <article className="invoice">
        <header className="invoice-head">
          <div className="invoice-seller">
            <LeafMark size={44} />
            <div>
              <strong>{seller}</strong>
              {settings?.invoiceAddress && <span>{settings.invoiceAddress}</span>}
              {settings?.invoicePhone && <span>{settings.invoicePhone}</span>}
            </div>
          </div>
          <div className="invoice-title">
            <h1>Invoice</h1>
            <span>{invoiceNo(order)}</span>
          </div>
        </header>

        <section className="invoice-meta">
          <div>
            <small>Bill to</small>
            <strong>{to || 'Walk-in customer'}</strong>
            {!walkIn && customer.phone && <span>{customer.phone}</span>}
            {!walkIn && customer.address && <span>{customer.address}</span>}
          </div>
          <div>
            <small>Date</small>
            <strong>{longDate(date)}</strong>
          </div>
        </section>

        <table className="invoice-lines">
          <thead>
            <tr>
              <th>Item</th>
              <th className="num">Qty</th>
              <th className="num">
                Price <span className="unit">(MVR)</span>
              </th>
              <th className="num">
                Amount <span className="unit">(MVR)</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {order.items.map((i, k) => (
              <tr key={k}>
                <td>{lineName(i, vName(i.varietyId))}</td>
                <td className="num">{i.unit === 'kg' ? `${i.qty} kg` : i.qty}</td>
                <td className="num">
                  {amount(i.price)}
                  {i.unit === 'kg' && '/kg'}
                </td>
                <td className="num">{amount(i.qty * i.price)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="invoice-bottom">
          {showPaid && due === 0 ? <p className="invoice-stamp">Paid</p> : <span />}
        <div className="invoice-totals">
          {order.deliveryFee > 0 && (
            <>
              <span>Subtotal</span>
              <span className="num">{amount(subtotal)}</span>
              <span>Delivery</span>
              <span className="num">{amount(order.deliveryFee)}</span>
            </>
          )}
          <strong>Total</strong>
          <strong className="num">{money(total)}</strong>
          {showPaid && (
            <>
              <span>Paid</span>
              <span className="num">{amount(paid)}</span>
              {due > 0 && (
                <>
                  <strong className="invoice-due">Balance due</strong>
                  <strong className="num invoice-due">{money(due)}</strong>
                </>
              )}
            </>
          )}
        </div>
        </div>

        <section className={`invoice-delivery ${delivery.tone}`}>
          <span className="invoice-delivery-icon" aria-hidden="true">
            {delivery.tone === 'ok' ? '✓' : delivery.tone === 'off' ? '✕' : '🚚'}
          </span>
          <div>
            <small>{pickup ? 'Pickup status' : 'Delivery status'}</small>
            <strong>{delivery.title}</strong>
            {delivery.detail && <span>{delivery.detail}</span>}
          </div>
        </section>

        <footer className="invoice-foot">
          {settings?.invoiceNote && <p>{settings.invoiceNote}</p>}
          <p>Thank you for buying fresh, locally grown lettuce.</p>
        </footer>
      </article>
    </div>
  )
}
