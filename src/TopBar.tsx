import { useLiveQuery } from 'dexie-react-hooks'
import { Link } from 'react-router-dom'
import { db } from './db'
import { useNow } from './hooks'
import { cloudConfigured, displayName, ROLE_LABEL, useSession, useSyncState } from './sync'

/** Top of every page: role, due tasks, a quick "new order" and who is signed in. */
export function TopBar() {
  const session = useSession()
  const link = useSyncState().link
  const now = useNow()
  const endOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime()
  const due = useLiveQuery(
    () => db.tasks.filter((t) => !t.doneAt && Date.parse(t.due) < endOfToday).count(),
    [endOfToday],
  )
  const signedIn = Boolean(session && (!link || session.user.id === link.userId))
  const name = displayName(session)

  return (
    <header className="topbar">
      {signedIn && link && (
        <Link
          to="/cloud"
          className={`topbar-role${link.role === 'super_admin' ? ' admin' : ''}`}
          title={link.role === 'super_admin' ? 'Manage access' : `${link.farmName}: your access`}
        >
          <span className="topbar-farm">{link.farmName} · </span>
          {ROLE_LABEL[link.role]}
        </Link>
      )}
      <Link to="/" className="topbar-bell" aria-label={`${due ?? 0} task(s) due today`} title="Tasks due today">
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
          <path
            d="M6 9a6 6 0 1 1 12 0c0 5 2 6.5 2 6.5H4S6 14 6 9Zm4 9.5a2 2 0 0 0 4 0"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        {!!due && <span className="topbar-count">{due > 9 ? '9+' : due}</span>}
      </Link>
      <Link to="/orders/new" className="topbar-action">
        New order
      </Link>
      {signedIn ? (
        <Link to="/cloud" className="topbar-user" title={session!.user.email}>
          <span className="avatar" aria-hidden="true">
            {name.charAt(0).toUpperCase()}
          </span>
          <span className="topbar-name">{name}</span>
        </Link>
      ) : (
        cloudConfigured &&
        session !== undefined && (
          <Link to="/cloud" className="topbar-user">
            Sign in
          </Link>
        )
      )}
    </header>
  )
}
