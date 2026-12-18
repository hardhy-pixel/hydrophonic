import { useLiveQuery } from 'dexie-react-hooks'
import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { db, type Expense, type ExpenseCategory } from '../db'
import { useNow } from '../hooks'
import { categoryLabel, EXPENSE_CATEGORIES } from '../labels'
import { formatDate, parseNum, toISODate } from '../logic'
import { money } from '../orders'
import { addMonths, monthLabel, monthOf } from '../report'
import { Empty, ErrorText, Field, Section } from '../ui'

const LAST_CATEGORY = 'leaflog.lastExpenseCategory'

type Draft = { category: ExpenseCategory; amount: string; note: string }

export function Expenses() {
  const today = toISODate(useNow())
  const [month, setMonth] = useState(monthOf(today))
  const expenses = useLiveQuery(
    () => db.expenses.where('date').between(`${month}-01`, `${month}-31`, true, true).reverse().sortBy('date'),
    [month],
  )
  const [prefill, setPrefill] = useState<Draft & { key: number }>()
  const [confirmDelete, setConfirmDelete] = useState<string>()
  if (!expenses) return null

  const total = expenses.reduce((s, e) => s + e.amount, 0)
  const byCat = EXPENSE_CATEGORIES.map((c) => ({
    ...c,
    sum: expenses.filter((e) => e.category === c.value).reduce((s, e) => s + e.amount, 0),
  })).filter((c) => c.sum > 0)

  return (
    <div className="page">
      <p>
        <Link to="/report">← Report</Link>
      </p>
      <h1>Expenses</h1>
      <ExpenseForm key={prefill?.key ?? 0} today={today} prefill={prefill} />

      <div className="month-nav">
        <button aria-label="Previous month" onClick={() => setMonth(addMonths(month, -1))}>
          ‹
        </button>
        <strong>{monthLabel(month)}</strong>
        <button aria-label="Next month" onClick={() => setMonth(addMonths(month, 1))} disabled={month >= monthOf(today)}>
          ›
        </button>
      </div>

      <Section title={`Total ${money(total)}`}>
        {byCat.length > 0 && (
          <p className="note">{byCat.map((c) => `${c.label} ${money(c.sum)}`).join(' · ')}</p>
        )}
        {expenses.length === 0 && <Empty>No expenses in {monthLabel(month)}.</Empty>}
        <ul className="list">
          {expenses.map((e) => (
            <li key={e.id} className="row static">
              <span>
                <strong>
                  {money(e.amount)} · {categoryLabel(e.category)}
                </strong>
                <small>
                  {formatDate(e.date)}
                  {e.note && ` · ${e.note}`}
                </small>
              </span>
              <span className="push-right buttons">
                <button
                  className="quiet"
                  onClick={() => {
                    setPrefill({ key: Date.now(), category: e.category, amount: String(e.amount), note: e.note ?? '' })
                    window.scrollTo({ top: 0, behavior: 'smooth' })
                  }}
                >
                  Again
                </button>
                {confirmDelete === e.id ? (
                  <button className="danger" onClick={() => db.expenses.delete(e.id!)}>
                    Delete
                  </button>
                ) : (
                  <button className="quiet" aria-label="Delete expense" onClick={() => setConfirmDelete(e.id)}>
                    ✕
                  </button>
                )}
              </span>
            </li>
          ))}
        </ul>
      </Section>
    </div>
  )
}

function ExpenseForm({ today, prefill }: { today: string; prefill?: Draft }) {
  const [date, setDate] = useState(today)
  const [category, setCategory] = useState<ExpenseCategory>(
    prefill?.category ?? ((localStorage.getItem(LAST_CATEGORY) as ExpenseCategory | null) || 'nutrients'),
  )
  const [amount, setAmount] = useState(prefill?.amount ?? '')
  const [note, setNote] = useState(prefill?.note ?? '')
  const [error, setError] = useState('')
  const [saved, setSaved] = useState('')

  async function save(e: FormEvent) {
    e.preventDefault()
    const n = parseNum(amount)
    if (n === undefined || n <= 0) return setError('Enter the amount spent.')
    if (!date) return setError('Choose a date.')
    const expense: Expense = { date, category, amount: Math.round(n * 100) / 100, note: note.trim() || undefined }
    await db.expenses.add(expense)
    localStorage.setItem(LAST_CATEGORY, category)
    setSaved(`Saved ${money(expense.amount)} ${categoryLabel(category)}.`)
    setAmount('')
    setNote('')
    setError('')
  }

  return (
    <form className="card form" onSubmit={save}>
      <div className="grid2">
        <Field label="Amount (MVR)">
          <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus={!!prefill} />
        </Field>
        <Field label="Category">
          <select value={category} onChange={(e) => setCategory(e.target.value as ExpenseCategory)}>
            {EXPENSE_CATEGORIES.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <div className="grid2">
        <Field label="Date">
          <input type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field label="Note" hint="Optional">
          <input value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </div>
      <ErrorText>{error}</ErrorText>
      {saved && !error && <p className="ok-text">{saved}</p>}
      <div className="buttons">
        <button type="submit" className="primary">
          Add expense
        </button>
      </div>
    </form>
  )
}
