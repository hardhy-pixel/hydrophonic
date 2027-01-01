import { Link } from 'react-router-dom'
import { MobileMenu } from './MobileMenu'
import { NotificationBell } from './NotificationBell'
import { cloudConfigured, displayName, ROLE_LABEL, useSession, useSyncState } from './sync'

/** Top of every page: role, notifications, a quick "new order" and who is signed in. */
export function TopBar() {
  const session = useSession()
  const link = useSyncState().link
  const signedIn = Boolean(session && (!link || session.user.id === link.userId))
  const name = displayName(session)

  return (
    <header className="topbar">
      <MobileMenu />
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
      <NotificationBell />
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
