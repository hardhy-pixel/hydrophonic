import type { Session } from '@supabase/supabase-js'
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { APP_VERSION } from '../appUpdate'
import { formatDateTime } from '../logic'
import {
  cloudConfigured,
  createFarmAndUpload,
  disconnectDevice,
  farmRecordCounts,
  joinFarmAndDownload,
  localRecordCount,
  myFarms,
  supabase,
  syncNow,
  useSession,
  useSyncState,
  type FarmChoice,
  displayName,
  ROLE_LABEL,
  setMyName,
  type FarmLink,
  type Role,
} from '../sync'

const ROLE_HELP: Record<Role, string> = {
  super_admin:
    'As super admin you see everything and decide who has access: add people, change their role, or remove them.',
  owner: 'As an owner you see everything, money included. The super admin manages who has access.',
  helper:
    'As a helper you can log batches, readings, harvests, tasks and deliveries. Money (payments, expenses, reports) is only visible to owners and the super admin.',
}
import { todayWork, validPhone, type Member } from '../team'
import { PhoneEditor, WhatsAppTasks } from '../TeamWhatsApp'
import { Badge, Empty, ErrorText, Field, Section } from '../ui'

export function Cloud() {
  const session = useSession()
  const sync = useSyncState()

  return (
    <div className="page">
      <p>
        <Link to="/setup">← Setup</Link>
      </p>
      <h1>Cloud sync and access</h1>
      {!cloudConfigured ? (
        <Empty>This copy of Leafy Grow has no cloud settings, so it works on this device only.</Empty>
      ) : session === undefined ? null : !session ? (
        <>
          {sync.link && (
            <p className="note">
              This device is linked to <strong>{sync.link.farmName}</strong> as {sync.link.email}. Sign in with that
              account to keep syncing.
            </p>
          )}
          <SignInForm />
        </>
      ) : sync.link && sync.link.userId !== session.user.id ? (
        <WrongAccount link={sync.link} email={session.user.email ?? ''} />
      ) : sync.link ? (
        <Linked link={sync.link} session={session} />
      ) : (
        <ChooseFarm session={session} />
      )}
      <p className="note">
        App version {APP_VERSION}. New versions install by themselves; if this one looks old, close every Leafy Grow
        tab or window and open it again.
      </p>
    </div>
  )
}

function SignInForm() {
  const [mode, setMode] = useState<'in' | 'up'>('in')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [info, setInfo] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError('')
    setInfo('')
    if (mode === 'up' && !name.trim()) return setError('Enter your name.')
    if (!email.includes('@')) return setError('Enter your email address.')
    if (password.length < 8) return setError('Use a password of at least 8 characters.')
    setBusy(true)
    try {
      if (mode === 'up') {
        const { data, error } = await supabase!.auth.signUp({
          email: email.trim(),
          password,
          options: { emailRedirectTo: location.origin + location.pathname, data: { name: name.trim() } },
        })
        if (error) throw error
        if (!data.session)
          setInfo('Account created. Open the email from Supabase and click the link to confirm, then sign in here.')
      } else {
        const { error } = await supabase!.auth.signInWithPassword({ email: email.trim(), password })
        if (error) throw error
      }
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="card form" onSubmit={submit}>
      <p>
        Sign in to keep this farm's records in the cloud, use Leafy Grow on more than one phone, and let helpers log
        readings and harvests.
      </p>
      <div className="tabs" role="tablist">
        <button type="button" role="tab" aria-selected={mode === 'in'} onClick={() => setMode('in')}>
          Sign in
        </button>
        <button type="button" role="tab" aria-selected={mode === 'up'} onClick={() => setMode('up')}>
          Create account
        </button>
      </div>
      {mode === 'up' && (
        <Field label="Your name" hint="Shown at the top of the app and to your team">
          <input autoComplete="name" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
      )}
      <Field label="Email">
        <input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
      </Field>
      <Field label="Password" hint={mode === 'up' ? 'At least 8 characters' : undefined}>
        <input
          type="password"
          autoComplete={mode === 'up' ? 'new-password' : 'current-password'}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      </Field>
      <ErrorText>{error}</ErrorText>
      {info && <p className="ok-text">{info}</p>}
      <div className="buttons">
        <button type="submit" className="primary" disabled={busy}>
          {mode === 'up' ? 'Create account' : 'Sign in'}
        </button>
      </div>
    </form>
  )
}

function WrongAccount({ link, email }: { link: FarmLink; email: string }) {
  return (
    <div className="card">
      <p>
        You're signed in as <strong>{email}</strong>, but this device is linked to <strong>{link.farmName}</strong> as{' '}
        <strong>{link.email}</strong>.
      </p>
      <div className="buttons">
        <button onClick={() => supabase!.auth.signOut()}>Sign out</button>
      </div>
    </div>
  )
}

/** The person's farms and how many records each holds, loaded together. */
function useMyFarms() {
  const [farms, setFarms] = useState<FarmChoice[]>()
  const [counts, setCounts] = useState<Map<string, number>>(new Map())
  const [localCount, setLocalCount] = useState(0)
  const [error, setError] = useState('')
  useEffect(() => {
    let live = true
    Promise.all([myFarms(), localRecordCount()])
      .then(async ([f, n]) => {
        if (!live) return
        setFarms(f)
        setLocalCount(n)
        const c = await farmRecordCounts(f.map((x) => x.farm_id))
        if (live) setCounts(c)
      })
      .catch((e: Error) => live && setError(e.message))
    return () => {
      live = false
    }
  }, [])
  return { farms, counts, localCount, error }
}

/** Lists farms with their size; picking one replaces this device's data with that farm's. */
function FarmList({
  session,
  farms,
  counts,
  localCount,
  currentId,
  pending = 0,
}: {
  session: Session
  farms: FarmChoice[]
  counts: Map<string, number>
  localCount: number
  currentId?: string
  pending?: number
}) {
  const [confirmJoin, setConfirmJoin] = useState<string>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const verb = currentId ? 'Switch to this farm' : 'Use on this device'

  async function join(f: FarmChoice) {
    setBusy(true)
    setError('')
    try {
      await joinFarmAndDownload(session, f)
      setConfirmJoin(undefined)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <ul className="list">
        {farms.map((f) => {
          const n = counts.get(f.farm_id)
          return (
            <li key={f.farm_id} className="row static">
              <span>
                <strong>{f.name}</strong> <Badge tone="info">{ROLE_LABEL[f.role]}</Badge>
                {f.farm_id === currentId && <Badge tone="ok">This device</Badge>}
                <small>
                  {n === undefined ? 'Counting records…' : n === 0 ? 'Empty: no records yet' : `${n} records in the cloud`}
                </small>
                {confirmJoin === f.farm_id && (localCount > 0 || pending > 0) && (
                  <small className="bad-text">
                    The {localCount} records on this device will be replaced by {f.name}'s records.
                    {pending > 0 && ` ${pending} change(s) here have not uploaded yet and will be lost.`}
                  </small>
                )}
              </span>
              {f.farm_id !== currentId && (
                <span className="push-right">
                  {confirmJoin === f.farm_id || localCount === 0 ? (
                    <button className="primary" disabled={busy} onClick={() => void join(f)}>
                      {verb}
                    </button>
                  ) : (
                    <button onClick={() => setConfirmJoin(f.farm_id)}>{verb}</button>
                  )}
                </span>
              )}
            </li>
          )
        })}
      </ul>
      <ErrorText>{error}</ErrorText>
    </>
  )
}

function ChooseFarm({ session }: { session: Session }) {
  const { farms, counts, localCount, error: loadError } = useMyFarms()
  const [name, setName] = useState('')
  const [showNew, setShowNew] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function run(fn: () => Promise<void>) {
    setBusy(true)
    setError('')
    try {
      await fn()
    } catch (e) {
      setError((e as Error).message)
      setBusy(false)
    }
  }

  return (
    <>
      <p>
        Signed in as <strong>{session.user.email}</strong>.{' '}
        <button className="link" onClick={() => supabase!.auth.signOut()}>
          Sign out
        </button>
      </p>
      <ErrorText>{loadError || error}</ErrorText>
      {farms === undefined && !loadError && <p className="note">Looking for your farms…</p>}

      {farms && farms.length > 0 && (
        <Section title="Your farms">
          <p className="note">Pick the farm whose records you want on this device.</p>
          <FarmList session={session} farms={farms} counts={counts} localCount={localCount} />
        </Section>
      )}

      {farms && farms.length > 0 && !showNew && (
        <p>
          <button className="quiet" onClick={() => setShowNew(true)}>
            Start a different farm…
          </button>
        </p>
      )}

      {farms && (farms.length === 0 || showNew) && (
        <Section title={farms.length ? 'Start a different farm' : 'Start your farm in the cloud'}>
          <form
            className="card form"
            onSubmit={(e) => {
              e.preventDefault()
              if (!name.trim()) return setError('Enter a farm name.')
              void run(() => createFarmAndUpload(session, name.trim()))
            }}
          >
            <Field label="Farm name">
              <input value={name} placeholder="e.g. Leafy Grow" onChange={(e) => setName(e.target.value)} />
            </Field>
            {farms.length > 0 && (
              <p className="bad-text">
                This makes a separate farm. It won't share any records with {farms.map((f) => f.name).join(', ')}.
              </p>
            )}
            <p className="note">
              {localCount > 0
                ? `The ${localCount} records on this device will be uploaded. You'll be the owner.`
                : "You'll be the owner. Add helpers afterwards."}
            </p>
            <div className="buttons">
              <button type="submit" className="primary" disabled={busy}>
                Create farm
              </button>
            </div>
          </form>
          {farms.length === 0 && (
            <p className="note">
              Helper? Ask the farm owner to add <strong>{session.user.email}</strong>, then reopen this page.
            </p>
          )}
        </Section>
      )}
    </>
  )
}

function Linked({ link, session }: { link: FarmLink; session: Session }) {
  const sync = useSyncState()
  const [confirmDisconnect, setConfirmDisconnect] = useState(false)
  const statusText: Record<string, string> = {
    idle: 'Up to date',
    syncing: 'Syncing…',
    offline: 'Offline: changes are saved here and upload when you are back online',
    error: 'Sync problem',
    'signed-out': 'Signed out',
  }

  return (
    <>
      <div className="card">
        <p>
          <strong>{link.farmName}</strong> <Badge tone="info">{ROLE_LABEL[link.role]}</Badge>
        </p>
        <p className="note">
          Signed in as {displayName(session)} ({session.user.email})
        </p>
        <p>
          <strong className={sync.status === 'error' ? 'bad-text' : sync.status === 'idle' ? 'ok-text' : ''}>
            {statusText[sync.status] ?? sync.status}
          </strong>
          {sync.message && <small className="bad-text"> {sync.message}</small>}
        </p>
        <p className="note">
          {sync.pending > 0 ? `${sync.pending} change(s) waiting to upload. ` : ''}
          {sync.lastSync ? `Last synced ${formatDateTime(new Date(sync.lastSync).toISOString())}.` : ''}
        </p>
        <div className="buttons">
          <button className="primary" onClick={() => void syncNow()} disabled={sync.status === 'syncing'}>
            Sync now
          </button>
        </div>
      </div>

      <OtherFarms session={session} link={link} pending={sync.pending} />

      <YourName session={session} />

      <People farmId={link.farmId} farmName={link.farmName} myId={session.user.id} canManage={link.role === 'super_admin'} />

      <p className="note">{ROLE_HELP[link.role]}</p>

      <Section title="This device">
        {!confirmDisconnect ? (
          <button className="quiet" onClick={() => setConfirmDisconnect(true)}>
            Disconnect this device
          </button>
        ) : (
          <div className="card">
            <p>
              This device stops syncing and signs out. Its records stay here; the farm's cloud copy is not changed.
              {sync.pending > 0 && <strong className="bad-text"> {sync.pending} change(s) have not uploaded yet.</strong>}
            </p>
            <div className="buttons">
              <button className="danger" onClick={() => void disconnectDevice()}>
                Disconnect
              </button>
              <button onClick={() => setConfirmDisconnect(false)}>Cancel</button>
            </div>
          </div>
        )}
      </Section>
    </>
  )
}

/** Shown when the person belongs to more than one farm, so a device on the wrong one can switch. */
function OtherFarms({ session, link, pending }: { session: Session; link: FarmLink; pending: number }) {
  const { farms, counts, localCount } = useMyFarms()
  if (!farms || farms.length < 2) return null
  return (
    <Section title="Your farms">
      <p className="note">
        You belong to {farms.length} farms. This device shows only <strong>{link.farmName}</strong>.
      </p>
      <FarmList
        session={session}
        farms={farms}
        counts={counts}
        localCount={localCount}
        currentId={link.farmId}
        pending={pending}
      />
    </Section>
  )
}

function YourName({ session }: { session: Session }) {
  const current = (session.user.user_metadata as { name?: string }).name ?? ''
  const [name, setName] = useState(current)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  const [busy, setBusy] = useState(false)

  async function save(e: FormEvent) {
    e.preventDefault()
    if (!name.trim()) return setError('Enter your name.')
    setBusy(true)
    setError('')
    try {
      await setMyName(name)
      setSaved(true)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Section title="Your name">
      <form className="card form" onSubmit={save}>
        <Field label="Name" hint="Shown at the top of the app and to your team">
          <input
            autoComplete="name"
            maxLength={60}
            value={name}
            onChange={(e) => {
              setName(e.target.value)
              setSaved(false)
            }}
          />
        </Field>
        <ErrorText>{error}</ErrorText>
        {saved && <p className="ok-text">Saved.</p>}
        <div className="buttons">
          <button type="submit" className="primary" disabled={busy || name.trim() === current.trim()}>
            Save name
          </button>
        </div>
      </form>
    </Section>
  )
}

interface Invite {
  email: string
  role: Role
  phone: string | null
}

const ROLE_OPTIONS: { value: Role; label: string }[] = [
  { value: 'helper', label: 'Helper (no money)' },
  { value: 'owner', label: 'Owner (everything)' },
  { value: 'super_admin', label: 'Super admin (everything + access)' },
]

async function fetchPeople(farmId: string, canManage: boolean) {
  const [m, i] = await Promise.all([
    supabase!.from('farm_members').select('user_id,email,name,role,phone').eq('farm_id', farmId).order('joined_at'),
    canManage
      ? supabase!.from('farm_invites').select('email,role,phone').eq('farm_id', farmId).order('created_at')
      : Promise.resolve({ data: [], error: null }),
  ])
  if (m.error || i.error) throw new Error((m.error ?? i.error)!.message)
  return { members: (m.data ?? []) as Member[], invites: (i.data ?? []) as Invite[] }
}

/** Everyone sees who is on the farm; only the super admin can change it. */
function People({
  farmId,
  farmName,
  myId,
  canManage,
}: {
  farmId: string
  farmName: string
  myId: string
  canManage: boolean
}) {
  const [members, setMembers] = useState<Member[]>([])
  const [invites, setInvites] = useState<Invite[]>([])
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<Role>('helper')
  const [phone, setPhone] = useState('')
  const work = useLiveQuery(todayWork, [])
  const [error, setError] = useState('')
  const [confirmRemove, setConfirmRemove] = useState<string>()

  const load = useCallback(async () => {
    try {
      const p = await fetchPeople(farmId, canManage)
      setMembers(p.members)
      setInvites(p.invites)
    } catch (e) {
      setError((e as Error).message)
    }
  }, [farmId, canManage])

  useEffect(() => {
    let live = true
    fetchPeople(farmId, canManage)
      .then((p) => {
        if (!live) return
        setMembers(p.members)
        setInvites(p.invites)
      })
      .catch((e: Error) => live && setError(e.message))
    return () => {
      live = false
    }
  }, [farmId, canManage])

  async function invite(e: FormEvent) {
    e.preventDefault()
    const em = email.trim().toLowerCase()
    if (!em.includes('@')) return setError('Enter their email address.')
    if (phone.trim() && !validPhone(phone)) return setError('Use digits with the country code, e.g. +960 7771234.')
    const { error } = await supabase!
      .from('farm_invites')
      .insert({ farm_id: farmId, email: em, role, phone: phone.trim() || null })
    if (error) return setError(error.code === '23505' ? 'That email is already invited.' : error.message)
    setEmail('')
    setPhone('')
    setError('')
    await load()
  }

  async function changeRole(userId: string, next: Role) {
    setError('')
    const { error } = await supabase!.rpc('set_member_role', { p_farm: farmId, p_user: userId, p_role: next })
    if (error) setError(error.message)
    await load()
    if (userId === myId) await syncNow() // picks up my own new role
  }

  const admins = members.filter((m) => m.role === 'super_admin').length

  return (
    <Section title={canManage ? 'Manage access' : 'People on this farm'}>
      <ul className="list">
        {members.map((m) => (
          <li key={m.user_id} className="row static person">
            <span className="avatar" aria-hidden="true">
              {(m.name || m.email).charAt(0).toUpperCase()}
            </span>
            <span>
              <strong>{m.name || m.email.split('@')[0]}</strong>
              {m.user_id === myId && <Badge tone="ok">You</Badge>}
              <small>
                {m.email}
                {m.phone && ` · WhatsApp ${m.phone}`}
              </small>
              {(canManage || m.user_id === myId) && (
                <PhoneEditor farmId={farmId} member={m} onSaved={() => void load()} />
              )}
            </span>
            <span className="push-right person-actions">
              {m.user_id !== myId && work && <WhatsAppTasks member={m} work={work} farmName={farmName} />}
              {canManage && !(m.user_id === myId && m.role === 'super_admin' && admins === 1) ? (
                <select
                  aria-label={`Role for ${m.name || m.email}`}
                  value={m.role}
                  onChange={(e) => void changeRole(m.user_id, e.target.value as Role)}
                >
                  {ROLE_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {ROLE_LABEL[o.value]}
                    </option>
                  ))}
                </select>
              ) : (
                <Badge tone={m.role === 'super_admin' ? 'ok' : 'info'}>{ROLE_LABEL[m.role]}</Badge>
              )}
              {canManage &&
                m.user_id !== myId &&
                (confirmRemove === m.user_id ? (
                  <button
                    className="danger"
                    onClick={async () => {
                      const { error } = await supabase!
                        .from('farm_members')
                        .delete()
                        .eq('farm_id', farmId)
                        .eq('user_id', m.user_id)
                      if (error) setError(error.message)
                      setConfirmRemove(undefined)
                      await load()
                    }}
                  >
                    Remove
                  </button>
                ) : (
                  <button className="quiet" onClick={() => setConfirmRemove(m.user_id)}>
                    Remove…
                  </button>
                ))}
            </span>
          </li>
        ))}
        {invites.map((i) => (
          <li key={i.email} className="row static">
            <span>
              <strong>{i.email}</strong> <Badge tone="warn">invited</Badge> <Badge>{ROLE_LABEL[i.role]}</Badge>
              {i.phone && <small>WhatsApp {i.phone}</small>}
              <small>Joins when they sign in to Leafy Grow with this email.</small>
            </span>
            <span className="push-right">
              <button
                className="quiet"
                onClick={async () => {
                  const { error } = await supabase!
                    .from('farm_invites')
                    .delete()
                    .eq('farm_id', farmId)
                    .eq('email', i.email)
                  if (error) setError(error.message)
                  await load()
                }}
              >
                Cancel
              </button>
            </span>
          </li>
        ))}
      </ul>
      {canManage && admins === 1 && (
        <p className="note">You're the only super admin. Make someone else super admin before changing your own role.</p>
      )}
      {canManage ? (
        <form className="card form" onSubmit={invite}>
          <div className="grid2">
            <Field label="Add someone by email">
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            </Field>
            <Field label="As">
              <select value={role} onChange={(e) => setRole(e.target.value as Role)}>
                {ROLE_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <Field label="WhatsApp number (optional)" hint="With the country code, e.g. +960 7771234">
            <input type="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
          </Field>
          <ErrorText>{error}</ErrorText>
          <div className="buttons">
            <button type="submit" className="primary">
              Invite
            </button>
          </div>
        </form>
      ) : (
        <ErrorText>{error}</ErrorText>
      )}
    </Section>
  )
}
