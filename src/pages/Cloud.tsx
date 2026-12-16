import type { Session } from '@supabase/supabase-js'
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { formatDateTime } from '../logic'
import {
  cloudConfigured,
  createFarmAndUpload,
  disconnectDevice,
  joinFarmAndDownload,
  localRecordCount,
  myFarms,
  supabase,
  syncNow,
  useSession,
  useSyncState,
  type FarmChoice,
  type FarmLink,
  type Role,
} from '../sync'
import { Badge, Empty, ErrorText, Field, Section } from '../ui'

export function Cloud() {
  const session = useSession()
  const sync = useSyncState()

  return (
    <div className="page">
      <p>
        <Link to="/setup">← Setup</Link>
      </p>
      <h1>Cloud sync and helpers</h1>
      {!cloudConfigured ? (
        <Empty>This copy of LeafLog has no cloud settings, so it works on this device only.</Empty>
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
    </div>
  )
}

function SignInForm() {
  const [mode, setMode] = useState<'in' | 'up'>('in')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [info, setInfo] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError('')
    setInfo('')
    if (!email.includes('@')) return setError('Enter your email address.')
    if (password.length < 8) return setError('Use a password of at least 8 characters.')
    setBusy(true)
    try {
      if (mode === 'up') {
        const { data, error } = await supabase!.auth.signUp({
          email: email.trim(),
          password,
          options: { emailRedirectTo: location.origin + location.pathname },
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
        Sign in to keep this farm's records in the cloud, use LeafLog on more than one phone, and let helpers log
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

function ChooseFarm({ session }: { session: Session }) {
  const [farms, setFarms] = useState<FarmChoice[]>()
  const [localCount, setLocalCount] = useState(0)
  const [name, setName] = useState('My farm')
  const [confirmJoin, setConfirmJoin] = useState<string>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let live = true
    Promise.all([myFarms(), localRecordCount()])
      .then(([f, n]) => {
        if (!live) return
        setFarms(f)
        setLocalCount(n)
      })
      .catch((e: Error) => live && setError(e.message))
    return () => {
      live = false
    }
  }, [])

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
      <ErrorText>{error}</ErrorText>
      {farms === undefined && !error && <p className="note">Looking for your farms…</p>}

      {farms && farms.length > 0 && (
        <Section title="Your farms">
          <ul className="list">
            {farms.map((f) => (
              <li key={f.farm_id} className="row static">
                <span>
                  <strong>{f.name}</strong> <Badge tone="info">{f.role}</Badge>
                  {confirmJoin === f.farm_id && localCount > 0 && (
                    <small className="bad-text">
                      The {localCount} records on this device will be replaced by the farm's records.
                    </small>
                  )}
                </span>
                <span className="push-right">
                  {confirmJoin === f.farm_id || localCount === 0 ? (
                    <button
                      className="primary"
                      disabled={busy}
                      onClick={() => run(() => joinFarmAndDownload(session, f))}
                    >
                      Use on this device
                    </button>
                  ) : (
                    <button onClick={() => setConfirmJoin(f.farm_id)}>Use on this device</button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </Section>
      )}

      {farms && (
        <Section title={farms.length ? 'Or start a new farm' : 'Start your farm in the cloud'}>
          <form
            className="card form"
            onSubmit={(e) => {
              e.preventDefault()
              if (!name.trim()) return setError('Enter a farm name.')
              void run(() => createFarmAndUpload(session, name.trim()))
            }}
          >
            <Field label="Farm name">
              <input value={name} onChange={(e) => setName(e.target.value)} />
            </Field>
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
          <strong>{link.farmName}</strong> <Badge tone="info">{link.role}</Badge>
        </p>
        <p className="note">Signed in as {session.user.email}</p>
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

      {link.role === 'owner' && <People farmId={link.farmId} myId={session.user.id} />}

      {link.role === 'helper' && (
        <p className="note">
          As a helper you can log batches, readings, harvests, stock, tasks and deliveries. Money (payments, expenses,
          reports) is only visible to owners.
        </p>
      )}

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

interface Member {
  user_id: string
  email: string
  role: Role
}
interface Invite {
  email: string
  role: Role
}

function People({ farmId, myId }: { farmId: string; myId: string }) {
  const [members, setMembers] = useState<Member[]>([])
  const [invites, setInvites] = useState<Invite[]>([])
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<Role>('helper')
  const [error, setError] = useState('')
  const [confirmRemove, setConfirmRemove] = useState<string>()

  const load = useCallback(async () => {
    const [m, i] = await Promise.all([
      supabase!.from('farm_members').select('user_id,email,role').eq('farm_id', farmId).order('joined_at'),
      supabase!.from('farm_invites').select('email,role').eq('farm_id', farmId).order('created_at'),
    ])
    if (m.error || i.error) return setError((m.error ?? i.error)!.message)
    setMembers((m.data ?? []) as Member[])
    setInvites((i.data ?? []) as Invite[])
  }, [farmId])

  useEffect(() => {
    let live = true
    void Promise.all([
      supabase!.from('farm_members').select('user_id,email,role').eq('farm_id', farmId).order('joined_at'),
      supabase!.from('farm_invites').select('email,role').eq('farm_id', farmId).order('created_at'),
    ]).then(([m, i]) => {
      if (!live) return
      if (m.error || i.error) return setError((m.error ?? i.error)!.message)
      setMembers((m.data ?? []) as Member[])
      setInvites((i.data ?? []) as Invite[])
    })
    return () => {
      live = false
    }
  }, [farmId])

  async function invite(e: FormEvent) {
    e.preventDefault()
    const em = email.trim().toLowerCase()
    if (!em.includes('@')) return setError('Enter the helper’s email address.')
    const { error } = await supabase!.from('farm_invites').insert({ farm_id: farmId, email: em, role })
    if (error) return setError(error.code === '23505' ? 'That email is already invited.' : error.message)
    setEmail('')
    setError('')
    await load()
  }

  return (
    <Section title="People">
      <ul className="list">
        {members.map((m) => (
          <li key={m.user_id} className="row static">
            <span>
              <strong>{m.email}</strong> <Badge tone="info">{m.role}</Badge>
              {m.user_id === myId && <small>You</small>}
            </span>
            {m.user_id !== myId && (
              <span className="push-right">
                {confirmRemove === m.user_id ? (
                  <button
                    className="danger"
                    onClick={async () => {
                      const { error } = await supabase!
                        .from('farm_members')
                        .delete()
                        .eq('farm_id', farmId)
                        .eq('user_id', m.user_id)
                      if (error) setError(error.message)
                      await load()
                    }}
                  >
                    Remove
                  </button>
                ) : (
                  <button className="quiet" onClick={() => setConfirmRemove(m.user_id)}>
                    Remove…
                  </button>
                )}
              </span>
            )}
          </li>
        ))}
        {invites.map((i) => (
          <li key={i.email} className="row static">
            <span>
              <strong>{i.email}</strong> <Badge tone="warn">invited</Badge> <Badge>{i.role}</Badge>
              <small>Joins when they sign in to LeafLog with this email.</small>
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
      <form className="card form" onSubmit={invite}>
        <div className="grid2">
          <Field label="Add someone by email">
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <Field label="As">
            <select value={role} onChange={(e) => setRole(e.target.value as Role)}>
              <option value="helper">Helper (no money)</option>
              <option value="owner">Owner (everything)</option>
            </select>
          </Field>
        </div>
        <ErrorText>{error}</ErrorText>
        <div className="buttons">
          <button type="submit" className="primary">
            Invite
          </button>
        </div>
      </form>
    </Section>
  )
}
