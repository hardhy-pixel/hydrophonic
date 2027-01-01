import { useEffect, useState } from 'react'
import { NavLink, useLocation } from 'react-router-dom'
import { Logo } from './Logo'
import { useIsAdmin, useIsHelper } from './sync'

const ICON: Record<string, string> = {
  report: 'M4 20V10m6 10V4m6 16v-7m4 7H2',
  expense: 'M12 5v14M5 12h14',
  gallery: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15 9.5a1 1 0 1 0 0-.01',
  customers: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-7 10a7 7 0 0 1 14 0M17 11a3 3 0 1 0 0-6M22 21a6 6 0 0 0-4-5.6',
  setup: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm7.4-3a7.4 7.4 0 0 0-.1-1.3l2-1.6-2-3.4-2.4 1a7.6 7.6 0 0 0-2.2-1.3L14.4 2h-4l-.4 2.4a7.6 7.6 0 0 0-2.2 1.3l-2.4-1-2 3.4 2 1.6a7.4 7.4 0 0 0 0 2.6l-2 1.6 2 3.4 2.4-1a7.6 7.6 0 0 0 2.2 1.3l.4 2.4h4l.4-2.4a7.6 7.6 0 0 0 2.2-1.3l2.4 1 2-3.4-2-1.6c.1-.4.1-.9.1-1.3Z',
  cloud: 'M7 18a5 5 0 1 1 .9-9.9A6 6 0 0 1 19 10a4 4 0 0 1-1 8H7Z',
}

function Icon({ name }: { name: string }) {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d={ICON[name]} />
    </svg>
  )
}

/**
 * Phones and tablets: a ☰ button at the top left opening a menu from the left with the pages
 * that are not in the bottom bar (Report, Expense, Gallery, Setup…). The desktop has them in its side menu.
 */
export function MobileMenu() {
  const [open, setOpen] = useState(false)
  const helper = useIsHelper()
  const admin = useIsAdmin()
  const { pathname } = useLocation()

  // Close after moving to another page.
  const [seenPath, setSeenPath] = useState(pathname)
  if (seenPath !== pathname) {
    setSeenPath(pathname)
    setOpen(false)
  }

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('keydown', onKey)
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = overflow
    }
  }, [open])

  const links = [
    !helper && { to: '/report', label: 'Report', icon: 'report' },
    !helper && { to: '/expenses', label: 'Expenses', icon: 'expense' },
    { to: '/gallery', label: 'Gallery', icon: 'gallery' },
    { to: '/customers', label: 'Customers', icon: 'customers' },
    { to: '/setup', label: 'Setup', icon: 'setup' },
    { to: '/cloud', label: admin ? 'Manage access' : 'Cloud & team', icon: 'cloud' },
  ].filter(Boolean) as { to: string; label: string; icon: string }[]

  return (
    <>
      <button
        type="button"
        className="menu-button"
        aria-label="Menu"
        aria-expanded={open}
        aria-controls="mobile-menu"
        onClick={() => setOpen(true)}
      >
        <span aria-hidden="true" />
      </button>
      {open && (
        <div className="menu-layer" onClick={() => setOpen(false)}>
          <nav id="mobile-menu" className="menu-drawer" aria-label="More pages" onClick={(e) => e.stopPropagation()}>
            <div className="menu-drawer-head">
              <Logo tagline={false} />
              <button type="button" className="menu-close" aria-label="Close menu" onClick={() => setOpen(false)}>
                ×
              </button>
            </div>
            <ul>
              {links.map((l) => (
                <li key={l.to}>
                  <NavLink to={l.to}>
                    <Icon name={l.icon} />
                    {l.label}
                  </NavLink>
                </li>
              ))}
            </ul>
          </nav>
        </div>
      )}
    </>
  )
}
