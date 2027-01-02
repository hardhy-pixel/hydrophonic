import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { db } from '../db'
import { PAY_LABEL, PAY_TONE, STATUS_LABEL } from '../labels'
import { formatDate, formatDateTime } from '../logic'
import { account, amount, deliverOrder, isOpen, orderHeads, orderTotal, payStatus, undoDelivery } from '../orders'
import { useIsHelper } from '../sync'
import { Badge, Empty, ErrorText, Section } from '../ui'

export function OrderDetail() {
  const helper = useIsHelper()
  const id = useParams().id!
  const order = useLiveQuery(async () => (await db.orders.get(id)) ?? null, [id])
  const varieties = useLiveQuery(() => db.varieties.toArray(), [])
  const customer = useLiveQuery(async () => (order ? db.customers.get(order.customerId) : undefined), [order?.customerId])
  const acct = useLiveQuery(async () => {
    if (!order) return undefined
    const [orders, payments] = await Promise.all([
      db.orders.where('customerId').equals(order.customerId).toArray(),
      db.payments.where('customerId').equals(order.customerId).toArray(),
    ])
    return account(orders, payments)
  }, [order])
  const [error, setError] = useState('')
  const [confirmCancel, setConfirmCancel] = useState(false)
  const [confirmUndo, setConfirmUndo] = useState(false)

  if (order === null) {
    return (
      <div className="page">
        <Empty>
          Order not found. <Link to="/orders">Back to orders</Link>
        </Empty>
      </div>
    )
  }
  if (!order || !varieties || !customer || !acct) return null

  const vName = (vid: string) => varieties.find((v) => v.id === vid)?.name ?? '?'
  const ps = order.status === 'delivered' ? payStatus(order, acct) : undefined
  const paid = acct.paidByOrder.get(order.id!) ?? 0

  async function deliver() {
    try {
      await deliverOrder(order!, vName)
      setError('')
    } catch (e) {
      setError((e as Error).message)
    }
  }

  return (
    <div className="page">
      <p>
        <Link to="/orders">← Orders</Link>
      </p>
      <h1>
        Order #{order.no} <Badge tone={order.status === 'cancelled' ? 'muted' : 'info'}>{STATUS_LABEL[order.status]}</Badge>
        {ps && !helper && <Badge tone={PAY_TONE[ps]}>{PAY_LABEL[ps]}</Badge>}
      </h1>
      <dl className="facts">
        <dt>Customer</dt>
        <dd>
          <Link to={`/customers/${customer.id}`}>{customer.name}</Link>
        </dd>
        <dt>{order.fulfilment === 'pickup' ? 'Pickup' : 'Delivery'}</dt>
        <dd>
          {formatDate(order.deliveryDate)}
          {order.fulfilment === 'delivery' && customer.address && ` · ${customer.address}`}
        </dd>
        {order.fromStanding && (
          <>
            <dt>Source</dt>
            <dd>Standing weekly order</dd>
          </>
        )}
        {order.deliveredAt && (
          <>
            <dt>Delivered</dt>
            <dd>{formatDateTime(order.deliveredAt)}</dd>
          </>
        )}
      </dl>

      <table className="table">
        <thead>
          <tr>
            <th>Lettuce</th>
            <th className="num">Qty</th>
            {!helper && <th className="num">Price (MVR)</th>}
            {!helper && <th className="num">Amount (MVR)</th>}
          </tr>
        </thead>
        <tbody>
          {order.items.map((i, k) => (
            <tr key={k}>
              <td>
                {vName(i.varietyId)}
                {i.grade === 'B' && ' (small)'}
                {i.unit === 'kg' && i.heads !== undefined && <small className="muted"> · about {i.heads} heads</small>}
              </td>
              <td className="num">{i.unit === 'kg' ? `${i.qty} kg` : i.qty}</td>
              {!helper && (
                <td className="num">
                  {amount(i.price)}
                  {i.unit === 'kg' && '/kg'}
                </td>
              )}
              {!helper && <td className="num">{amount(i.qty * i.price)}</td>}
            </tr>
          ))}
          {order.deliveryFee > 0 && !helper && (
            <tr>
              <td colSpan={3}>Delivery fee</td>
              <td className="num">{amount(order.deliveryFee)}</td>
            </tr>
          )}
        </tbody>
        <tfoot>
          {helper ? (
            <tr>
              <th>Total</th>
              <th className="num">{orderHeads(order)} heads</th>
            </tr>
          ) : (
            <tr>
              <th colSpan={3}>Total</th>
              <th className="num">{amount(orderTotal(order))}</th>
            </tr>
          )}
          {order.status === 'delivered' && !helper && (
            <tr>
              <td colSpan={3}>Paid (oldest orders are covered first)</td>
              <td className="num">{amount(paid)}</td>
            </tr>
          )}
        </tfoot>
      </table>
      {order.notes && <p className="note">{order.notes}</p>}
      {order.status !== 'cancelled' && !helper && (
        <p>
          <Link className="button" to={`/orders/${order.id}/invoice`}>
            🧾 Invoice
          </Link>
        </p>
      )}

      {isOpen(order) && (
        <Section title="Next step">
          <div className="buttons">
            {order.status === 'confirmed' && (
              <button onClick={() => db.orders.update(order.id!, { status: 'packed' })}>Mark packed</button>
            )}
            <button className="primary" onClick={deliver}>
              Mark delivered (harvests from ready batches)
            </button>
            <Link className="button" to={`/orders/${order.id}/edit`}>
              Edit
            </Link>
            {!confirmCancel ? (
              <button className="quiet" onClick={() => setConfirmCancel(true)}>
                Cancel order
              </button>
            ) : (
              <button className="danger" onClick={() => db.orders.update(order.id!, { status: 'cancelled' })}>
                Yes, cancel order #{order.no}
              </button>
            )}
          </div>
          <ErrorText>{error}</ErrorText>
        </Section>
      )}
      {order.status === 'delivered' && (
        <Section title="Marked delivered by mistake?">
          {!confirmUndo ? (
            <button className="quiet" onClick={() => setConfirmUndo(true)}>
              Undo delivery
            </button>
          ) : (
            <>
              <p className="note">
                The order becomes open again and its {orderHeads(order)} heads go back into the batches they were cut
                from.{!helper && ' Payments stay on the customer’s account.'}
              </p>
              <div className="buttons">
                <button
                  className="danger"
                  onClick={async () => {
                    try {
                      await undoDelivery(order)
                      setError('')
                    } catch (e) {
                      setError((e as Error).message)
                    }
                    setConfirmUndo(false)
                  }}
                >
                  Yes, undo delivery of order #{order.no}
                </button>
                <button className="quiet" onClick={() => setConfirmUndo(false)}>
                  Keep it delivered
                </button>
              </div>
            </>
          )}
          <ErrorText>{error}</ErrorText>
        </Section>
      )}
      {order.status === 'delivered' && ps !== 'paid' && !helper && (
        <p>
          <Link to={`/customers/${customer.id}`}>Record a payment from {customer.name} →</Link>
        </p>
      )}
    </div>
  )
}
