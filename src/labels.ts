import type { CustomerType, OrderStatus } from './db'
import type { PayStatus } from './orders'
import type { Tone } from './ui'

export const CUSTOMER_TYPES: { value: CustomerType; label: string }[] = [
  { value: 'restaurant', label: 'Restaurant' },
  { value: 'hotel', label: 'Hotel' },
  { value: 'household', label: 'Household' },
  { value: 'other', label: 'Other' },
]

export const STATUS_LABEL: Record<OrderStatus, string> = {
  confirmed: 'Confirmed',
  packed: 'Packed',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
}

export const PAY_TONE: Record<PayStatus, Tone> = {
  unpaid: 'bad',
  part: 'warn',
  paid: 'ok',
}

export const PAY_LABEL: Record<PayStatus, string> = {
  unpaid: 'unpaid',
  part: 'part paid',
  paid: 'paid',
}
