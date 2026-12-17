import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { db } from './db'
import { useNow } from './hooks'
import { notifications, type Notice } from './notifications'

const TONE_LABEL: Record<Notice['tone'], string> = { bad: 'Needs action', warn: 'Soon', info: 'Today' }

/** Bell in the top bar: a count, and a list of what needs attention when tapped. */
export function NotificationBell() {
  const now = useNow()
  const minute = Math.floor(now.getTime() / 60_000)
  const notices = useLiveQuery(() => notifications(new Date(minute * 60_000)), [minute])
  const wrap = useRef<HTMLDivElement>(null)
  const { pathname } = useLocation()
  // Remember which page it was opened on: going to another page closes it.
  const [openOn, setOpenOn] = useState<string | null>(null)
  const open = openOn === pathname
  const setOpen = (v: boolean | ((o: boolean) => boolean)) =>
    setOpenOn((cur) => ((typeof v === 'function' ? v(cur === pathname) : v) ? pathname : null))

  // Close when tapping outside or pressing Escape.
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent | TouchEvent) => {
      if (wrap.current && !wrap.current.contains(e.target as Node)) setOpenOn(null)
    }
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpenOn(null)
    document.addEventListener('mousedown', onDown)
    document.addEventListener('touchstart', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('touchstart', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const list = notices ?? []
  const urgent = list.filter((n) => n.tone !== 'info').length

  return (
    <div className="bell-wrap" ref={wrap}>
      <button
        type="button"
        className={`topbar-bell${open ? ' open' : ''}`}
        aria-label={`Notifications: ${list.length}`}
        aria-expanded={open}
        aria-haspopup="dialog"
        title="Notifications"
        onClick={() => setOpen((o) => !o)}
      >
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
        {list.length > 0 && (
          <span className={`topbar-count${urgent ? '' : ' calm'}`}>{list.length > 9 ? '9+' : list.length}</span>
        )}
      </button>

      {open && (
        <div className="notif-panel" role="dialog" aria-label="Notifications">
          <div className="notif-head">
            <strong>Notifications</strong>
            <small>{list.length === 0 ? 'All clear' : `${list.length} item(s)`}</small>
          </div>
          {list.length === 0 ? (
            <p className="notif-empty">Nothing needs attention right now.</p>
          ) : (
            <ul className="notif-list">
              {list.map((n) => (
                <li key={n.key} className={`notif ${n.tone}`}>
                  <Link to={n.to} onClick={() => setOpen(false)}>
                    <span className="notif-dot" aria-hidden="true" />
                    <span>
                      <span className="notif-text">{n.text}</span>
                      <small>
                        {TONE_LABEL[n.tone]}
                        {n.detail && ` · ${n.detail}`}
                      </small>
                    </span>
                  </Link>
                  {n.taskId && (
                    <button
                      type="button"
                      className="notif-done"
                      title="Mark done"
                      onClick={() => db.tasks.update(n.taskId!, { doneAt: new Date().toISOString() })}
                    >
                      Done
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}
