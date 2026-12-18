import { db, type Customer, type Order, type Task } from './db'
import { toISODate } from './logic'
import { isOpen, orderHeads } from './orders'
import { supabase, type Role } from './sync'

// The farm's team (from the cloud) and the WhatsApp message that tells a helper what to do today.
// WhatsApp opens with the message filled in; the person presses Send themselves.

export interface Member {
  user_id: string
  email: string
  name: string | null
  role: Role
  phone: string | null
}

export const memberName = (m: Pick<Member, 'name' | 'email'>) => m.name || m.email.split('@')[0]

export async function fetchTeam(farmId: string): Promise<Member[]> {
  const { data, error } = await supabase!
    .from('farm_members')
    .select('user_id,email,name,role,phone')
    .eq('farm_id', farmId)
    .order('joined_at')
  if (error) throw new Error(error.message)
  return (data ?? []) as Member[]
}

/** Saves a WhatsApp number (the super admin for anyone, everyone for themselves). */
export async function setMemberPhone(farmId: string, userId: string, phone: string): Promise<void> {
  const { error } = await supabase!.rpc('set_member_phone', { p_farm: farmId, p_user: userId, p_phone: phone })
  if (error) throw new Error(error.message.includes('check constraint') ? 'Use digits only, with the country code, e.g. +960 7771234.' : error.message)
}

/** Loose check before saving: digits with an optional +, spaces, dashes or brackets. */
export const validPhone = (s: string) => /^\+?[0-9 ()-]{6,20}$/.test(s.trim())

export interface TodayWork {
  tasks: Task[]
  orders: Order[]
  customers: Customer[]
  startOfToday: number
}

/** Open tasks due by tonight (overdue first) and today's open deliveries. Use with useLiveQuery. */
export async function todayWork(): Promise<TodayWork> {
  const now = new Date()
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const endOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime()
  const [tasks, orders, customers] = await Promise.all([
    db.tasks.orderBy('due').filter((t) => !t.doneAt && Date.parse(t.due) < endOfToday).toArray(),
    db.orders.where('deliveryDate').equals(toISODate(now)).filter(isOpen).toArray(),
    db.customers.toArray(),
  ])
  return { tasks, orders, customers, startOfToday }
}

/**
 * Today's work as a WhatsApp message. Built ahead of the click (not awaited on it),
 * so phone browsers don't block WhatsApp from opening.
 */
export function todayMessage(work: TodayWork, toName: string, farmName?: string): string {
  const { tasks, orders, customers, startOfToday } = work
  const lines = [`Hi ${toName}, today's work${farmName ? ` at ${farmName}` : ''}:`]
  if (tasks.length) {
    lines.push('', 'Tasks:')
    for (const t of tasks) lines.push(`- ${t.title}${Date.parse(t.due) < startOfToday ? ' (overdue)' : ''}`)
  }
  if (orders.length) {
    lines.push('', 'Deliveries:')
    for (const o of orders) {
      const c = customers.find((x) => x.id === o.customerId)?.name ?? 'customer'
      lines.push(`- Order #${o.no ?? ''}: ${orderHeads(o)} heads for ${c} (${o.fulfilment})`)
    }
  }
  if (!tasks.length && !orders.length) lines.push('', 'No tasks or deliveries due today.')
  lines.push('', 'Please tick them off in Leafy Grow when done. Thank you!')
  return lines.join('\n')
}
