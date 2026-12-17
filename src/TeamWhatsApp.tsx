import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { whatsappLink } from './orders'
import { useSession, useSyncState } from './sync'
import { fetchTeam, memberName, setMemberPhone, todayMessage, todayWork, validPhone, type Member, type TodayWork } from './team'
import { ErrorText } from './ui'

/** Opens WhatsApp with today's tasks and deliveries written out for this person. */
export function WhatsAppTasks({ member, work, farmName }: { member: Member; work: TodayWork; farmName?: string }) {
  if (!member.phone) return null
  return (
    <a
      className="button whatsapp"
      href={whatsappLink(member.phone, todayMessage(work, memberName(member), farmName))}
      target="_blank"
      rel="noreferrer"
    >
      WhatsApp tasks
    </a>
  )
}

/** Small inline form to add or change a WhatsApp number. */
export function PhoneEditor({ farmId, member, onSaved }: { farmId: string; member: Member; onSaved: () => void }) {
  const [open, setOpen] = useState(false)
  const [phone, setPhone] = useState(member.phone ?? '')
  const [error, setError] = useState('')

  async function save(e: FormEvent) {
    e.preventDefault()
    if (phone.trim() && !validPhone(phone)) return setError('Use digits with the country code, e.g. +960 7771234.')
    try {
      await setMemberPhone(farmId, member.user_id, phone)
      setOpen(false)
      setError('')
      onSaved()
    } catch (err) {
      setError((err as Error).message)
    }
  }

  if (!open)
    return (
      <button className="link" onClick={() => setOpen(true)}>
        {member.phone ? 'Change number' : 'Add WhatsApp number'}
      </button>
    )
  return (
    <form className="phone-form" onSubmit={save}>
      <input
        type="tel"
        inputMode="tel"
        autoComplete="tel"
        placeholder="+960 7771234"
        aria-label={`WhatsApp number for ${memberName(member)}`}
        value={phone}
        onChange={(e) => setPhone(e.target.value)}
        autoFocus
      />
      <button type="submit" className="primary">
        Save
      </button>
      <button type="button" onClick={() => setOpen(false)}>
        Cancel
      </button>
      <ErrorText>{error}</ErrorText>
    </form>
  )
}

/** Today screen: send today's tasks to each helper on WhatsApp. Needs the cloud (for the team list). */
export function SendTasksPanel({ onClose }: { onClose: () => void }) {
  const link = useSyncState().link
  const session = useSession()
  const work = useLiveQuery(todayWork, [])
  const [team, setTeam] = useState<Member[]>()
  const [error, setError] = useState('')

  useEffect(() => {
    if (!link) return
    let live = true
    fetchTeam(link.farmId)
      .then((t) => live && setTeam(t))
      .catch((e: Error) => live && setError(e.message === 'Failed to fetch' ? 'You are offline. Try again with signal.' : e.message))
    return () => {
      live = false
    }
  }, [link])

  const others = (team ?? []).filter((m) => m.user_id !== session?.user.id)
  return (
    <div className="card send-tasks">
      <div className="section-head">
        <strong>Send today's tasks on WhatsApp</strong>
        <button className="quiet" onClick={onClose}>
          Close
        </button>
      </div>
      {!link ? (
        <p className="note">
          Connect to the cloud first in <Link to="/cloud">Cloud &amp; team</Link>, then add your helpers.
        </p>
      ) : (
        <>
          <ErrorText>{error}</ErrorText>
          {team && others.length === 0 && (
            <p className="note">
              No helpers yet. Add them in <Link to="/cloud">Manage access</Link>.
            </p>
          )}
          {work && (
            <ul className="list">
              {others.map((m) => (
                <li key={m.user_id} className="row static">
                  <span>
                    <strong>{memberName(m)}</strong>
                    <small>{m.phone ?? 'No WhatsApp number yet'}</small>
                  </span>
                  <span className="push-right">
                    {m.phone ? (
                      <WhatsAppTasks member={m} work={work} farmName={link.farmName} />
                    ) : (
                      <Link to="/cloud">Add number</Link>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {work && (
            <p className="note">
              The message lists {work.tasks.length} task(s) and {work.orders.length} delivery(ies) due today. WhatsApp
              opens with it written out; check it and press Send.
            </p>
          )}
        </>
      )}
    </div>
  )
}
