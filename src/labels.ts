import type { CustomerType, ExpenseCategory, OrderStatus } from './db'

export const EXPENSE_CATEGORIES: { value: ExpenseCategory; label: string }[] = [
  { value: 'seeds', label: 'Seeds' },
  { value: 'nutrients', label: 'Nutrients and pH' },
  { value: 'media', label: 'Sponges and media' },
  { value: 'electricity', label: 'Electricity' },
  { value: 'water', label: 'Water' },
  { value: 'packaging', label: 'Packaging' },
  { value: 'transport', label: 'Fuel and transport' },
  { value: 'labour', label: 'Labour' },
  { value: 'equipment', label: 'Equipment' },
  { value: 'other', label: 'Other' },
]

export const categoryLabel = (c: ExpenseCategory) => EXPENSE_CATEGORIES.find((x) => x.value === c)?.label ?? c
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
