import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { db } from './db'
import { useNow } from './hooks'
import { toISODate } from './logic'
import { notifications, type Notice } from './notifications'

const TONE_LABEL: Record<Notice['tone'], string> = { bad: 'Needs action', warn: 'Soon', info: 'Today' }

// Cleared notices are hidden on this device for the rest of the day. A notice is recognised by
// its key and wording, so a changed problem (e.g. a new reading out of range) shows again.
const CLEARED_KEY = 'leafy.clearedNotices'
const noticeId = (n: Notice, day: string) => `${day}|${n.key}|${n.text}`

function loadCleared(day: string): string[] {
  try {
    const all = JSON.parse(localStorage.getItem(CLEARED_KEY) ?? '[]') as string[]
    return all.filter((x) => x.startsWith(`${day}|`)) // older days drop off
  } catch {
    return []
  }
}

/** Bell in the top bar: a count, and a list of what needs attention when tapped. */
export function NotificationBell() {
  const now = useNow()
  const minute = Math.floor(now.getTime() / 60_000)
  const notices = useLiveQuery(() => notifications(new Date(minute * 60_000)), [minute])
  const today = toISODate(now)
  const [cleared, setClearedState] = useState<{ day: string; ids: string[] }>(() => ({ day: today, ids: loadCleared(today) }))
  const clearedIds = cleared.day === today ? cleared.ids : []
  const setCleared = (ids: string[]) => {
    localStorage.setItem(CLEARED_KEY, JSON.stringify(ids))
    setClearedState({ day: today, ids })
  }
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

  const all = notices ?? []
  const list = all.filter((n) => !clearedIds.includes(noticeId(n, today)))
  const hidden = all.length - list.length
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
            {list.length > 0 ? (
              <button
                type="button"
                className="notif-clear-all"
                onClick={() => setCleared([...clearedIds, ...list.map((n) => noticeId(n, today))])}
              >
                Clear all
              </button>
            ) : (
              <small>All clear</small>
            )}
          </div>
          {list.length === 0 ? (
            <div className="notif-empty">
              <p>{hidden ? 'All cleared for today.' : 'Nothing needs attention right now.'}</p>
              {hidden > 0 && (
                <>
                  <small>Anything still needing attention shows again tomorrow.</small>
                  <button type="button" className="quiet small" onClick={() => setCleared([])}>
                    Show {hidden} cleared
                  </button>
                </>
              )}
            </div>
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
                  <button
                    type="button"
                    className="notif-dismiss"
                    aria-label={`Clear: ${n.text}`}
                    title="Clear"
                    onClick={() => setCleared([...clearedIds, noticeId(n, today)])}
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}
