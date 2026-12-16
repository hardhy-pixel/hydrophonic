import { Link } from 'react-router-dom'
import { useNow } from './hooks'
import { cloudConfigured, useSyncState } from './sync'

/** One quiet line on the Today screen: is this device's data in the cloud? */
export function SyncLine() {
  const s = useSyncState()
  const now = useNow()
  if (!cloudConfigured) return null
  if (!s.link)
    return (
      <p className="note">
        <Link to="/cloud">Back up to the cloud and add helpers →</Link>
      </p>
    )

  const mins = s.lastSync ? Math.round((now.getTime() - s.lastSync) / 60000) : undefined
  const when = mins === undefined ? '' : mins < 1 ? 'just now' : mins < 60 ? `${mins} min ago` : `${Math.round(mins / 60)} h ago`
  const text =
    s.status === 'syncing'
      ? 'Syncing…'
      : s.status === 'offline'
        ? `Offline · ${s.pending} change(s) will upload later`
        : s.status === 'error' || s.status === 'signed-out'
          ? `Not syncing: ${s.message ?? 'open Cloud sync'}`
          : s.pending > 0
            ? `${s.pending} change(s) uploading soon`
            : `Synced ${when}`
  const bad = s.status === 'error' || s.status === 'signed-out'

  return (
    <p className="note">
      <Link to="/cloud" className={bad ? 'bad-text' : undefined}>
        ☁ {text}
      </Link>
    </p>
  )
}
