import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useState, type ChangeEvent } from 'react'
import { db, type Photo } from '../db'
import { formatDate, formatDateTime, toISODate } from '../logic'
import { addPhotos, galleryOrder, removePhoto, setPhotoDescription } from '../photos'
import { displayName, photoFile, useIsHelper, useSession } from '../sync'
import { ZoomImage } from '../ZoomImage'
import { Empty, ErrorText } from '../ui'

interface Picked {
  file: File
  url: string // preview
  description: string
}

const LAYOUT_KEY = 'leafy.galleryLayout'

/** Farm photos, newest first, grouped by the day they were added. */

export function Gallery() {
  const photos = useLiveQuery(() => db.photos.toArray().then((all) => all.sort(galleryOrder)), [])
  const session = useSession()
  const [picked, setPicked] = useState<Picked[]>([])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [openId, setOpenId] = useState<string | null>(null)
  const [layout, setLayoutState] = useState<'grid' | 'large'>(() =>
    localStorage.getItem(LAYOUT_KEY) === 'large' ? 'large' : 'grid',
  )
  const setLayout = (l: 'grid' | 'large') => {
    localStorage.setItem(LAYOUT_KEY, l)
    setLayoutState(l)
  }

  function pick(e: ChangeEvent<HTMLInputElement>) {
    const files = [...(e.target.files ?? [])].filter((f) => f.type.startsWith('image/'))
    e.target.value = '' // the same photo can be picked again later
    setError('')
    setPicked((cur) => [...cur, ...files.map((file) => ({ file, url: URL.createObjectURL(file), description: '' }))])
  }

  function clearPicked() {
    picked.forEach((p) => URL.revokeObjectURL(p.url))
    setPicked([])
  }

  async function save() {
    setSaving(true)
    setError('')
    try {
      // Picked first = oldest, so the last one picked ends up on top.
      await addPhotos(picked, session ? displayName(session) : undefined)
      clearPicked()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  if (!photos) return null
  const days = groupByDay(photos)
  const open = openId ? photos.findIndex((p) => p.id === openId) : -1

  return (
    <div className="page gallery">
      <div className="section-head">
        <h1>Gallery</h1>
        <label className="button primary file-button">
          + Add photos
          <input type="file" accept="image/*" multiple onChange={pick} />
        </label>
      </div>
      <p className="lead">Photos of the farm, newest first. Add a description if you like.</p>

      {picked.length > 0 && (
        <section className="card form new-photos" aria-label="New photos">
          <h2>
            {picked.length} new photo{picked.length === 1 ? '' : 's'}
          </h2>
          <ul className="new-photo-list">
            {picked.map((p, k) => (
              <li key={p.url}>
                <img src={p.url} alt="" />
                <span className="new-photo-fields">
                  <textarea
                    rows={2}
                    value={p.description}
                    placeholder="Description (optional)"
                    aria-label={`Description for photo ${k + 1}`}
                    onChange={(e) =>
                      setPicked(picked.map((x, i) => (i === k ? { ...x, description: e.target.value } : x)))
                    }
                  />
                  <button
                    type="button"
                    className="quiet small"
                    onClick={() => {
                      URL.revokeObjectURL(p.url)
                      setPicked(picked.filter((_, i) => i !== k))
                    }}
                  >
                    Leave out
                  </button>
                </span>
              </li>
            ))}
          </ul>
          <ErrorText>{error}</ErrorText>
          <div className="buttons">
            <button type="button" className="primary" disabled={saving} onClick={save}>
              {saving ? 'Saving…' : `Save ${picked.length} photo${picked.length === 1 ? '' : 's'}`}
            </button>
            <button type="button" className="quiet" disabled={saving} onClick={clearPicked}>
              Cancel
            </button>
          </div>
        </section>
      )}

      {photos.length === 0 && picked.length === 0 && (
        <Empty>No photos yet. Tap “+ Add photos” to take one or choose from your phone.</Empty>
      )}

      {photos.length > 0 && (
        <div className="gallery-toolbar">
          <span className="muted">
            {photos.length} photo{photos.length === 1 ? '' : 's'} · tap one to open it full screen
          </span>
          <div className="tabs" role="tablist" aria-label="Gallery view">
            <button role="tab" aria-selected={layout === 'grid'} onClick={() => setLayout('grid')}>
              Grid
            </button>
            <button role="tab" aria-selected={layout === 'large'} onClick={() => setLayout('large')}>
              Large
            </button>
          </div>
        </div>
      )}

      {days.map(({ day, list }) => (
        <section key={day} className="gallery-day">
          <h2>
            {dayLabel(day)} <small>{list.length} photo{list.length === 1 ? '' : 's'}</small>
          </h2>
          <ul className={`gallery-grid${layout === 'large' ? ' large' : ''}`}>
            {list.map((p, k) => (
              <li key={p.id} className={k === 0 && list.length >= 3 ? 'feature' : undefined}>
                <button type="button" className="gallery-tile" onClick={() => setOpenId(p.id!)}>
                  <img src={p.thumb} alt={p.description ?? 'Farm photo'} loading="lazy" />
                  {p.description && <span className="gallery-caption">{p.description}</span>}
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}

      {open >= 0 && (
        <Viewer
          photo={photos[open]}
          index={open}
          total={photos.length}
          newer={open > 0 ? photos[open - 1].id : undefined}
          older={open < photos.length - 1 ? photos[open + 1].id : undefined}
          go={setOpenId}
          close={() => setOpenId(null)}
        />
      )}
    </div>
  )
}

function groupByDay(photos: Photo[]): { day: string; list: Photo[] }[] {
  const out: { day: string; list: Photo[] }[] = []
  for (const p of photos) {
    const day = toISODate(new Date(p.addedAt))
    if (out.at(-1)?.day === day) out.at(-1)!.list.push(p)
    else out.push({ day, list: [p] })
  }
  return out
}

function dayLabel(day: string): string {
  const today = new Date()
  if (day === toISODate(today)) return 'Today'
  today.setDate(today.getDate() - 1)
  if (day === toISODate(today)) return 'Yesterday'
  const label = formatDate(day)
  return day.slice(0, 4) === String(new Date().getFullYear()) ? label : `${label} ${day.slice(0, 4)}`
}

/** Line icons for the photo viewer (24px, drawn with the current colour). */
function Icon({ name }: { name: 'share' | 'download' | 'close' | 'info' | 'prev' | 'next' | 'grid' }) {
  const paths: Record<typeof name, string> = {
    share: 'M18 8a3 3 0 1 0-2.8-4M6 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm12 7a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM8.6 13.5l6.8 4M15.4 6.5l-6.8 4',
    download: 'M12 4v11m0 0-4.5-4.5M12 15l4.5-4.5M5 20h14',
    close: 'M6 6l12 12M18 6 6 18',
    info: 'M12 11v6m0-9.5v.5M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z',
    prev: 'M20 12H4m0 0 6-6m-6 6 6 6',
    next: 'M4 12h16m0 0-6-6m6 6-6 6',
    grid: 'M5 5h3v3H5zM10.5 5h3v3h-3zM16 5h3v3h-3zM5 10.5h3v3H5zM10.5 10.5h3v3h-3zM16 10.5h3v3h-3zM5 16h3v3H5zM10.5 16h3v3h-3zM16 16h3v3h-3z',
  }
  return (
    <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d={paths[name]} />
    </svg>
  )
}

/**
 * One photo, full screen on black: "3 / 128" at the top, share, download, details and close,
 * arrows at the sides (or swipe), zoom, and a grid button back to the gallery.
 */
function Viewer({
  photo,
  index,
  total,
  newer,
  older,
  go,
  close,
}: {
  photo: Photo
  index: number
  total: number
  newer?: string
  older?: string
  go: (id: string) => void
  close: () => void
}) {
  const id = photo.id!
  const [full, setFull] = useState<{ id: string; url: string | null; blob: Blob | null } | null>(null)
  const [info, setInfo] = useState(false)
  const [note, setNote] = useState('')

  useEffect(() => {
    let alive = true
    let url: string | null = null
    void photoFile(id).then((blob) => {
      if (!alive) return
      url = blob ? URL.createObjectURL(blob) : null
      setFull({ id, url, blob: blob ?? null })
    })
    return () => {
      alive = false
      if (url) URL.revokeObjectURL(url)
    }
  }, [id])

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.target instanceof HTMLTextAreaElement) return
      if (e.key === 'Escape') close()
      else if (e.key === 'ArrowLeft' && newer) go(newer)
      else if (e.key === 'ArrowRight' && older) go(older)
    }
    document.addEventListener('keydown', onKey)
    // The page behind stays still while the photo is open.
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = overflow
    }
  }, [newer, older, go, close])

  useEffect(() => {
    if (!note) return
    const t = setTimeout(() => setNote(''), 2500)
    return () => clearTimeout(t)
  }, [note])

  const loaded = full?.id === id
  const src = loaded && full.url ? full.url : photo.thumb
  const fileName = `leafy-grow-${toISODate(new Date(photo.takenAt ?? photo.addedAt))}-${id.slice(0, 4)}.jpg`

  async function share() {
    const blob = loaded && full.blob ? full.blob : await (await fetch(photo.thumb)).blob()
    const file = new File([blob], fileName, { type: 'image/jpeg' })
    try {
      if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], text: photo.description })
      else setNote('Sharing photos isn’t supported in this browser. Use download instead.')
    } catch {
      // Closing the share sheet is not an error.
    }
  }

  return (
    <div className={`lightbox${info ? ' info-open' : ''}`} role="dialog" aria-modal="true" aria-label={`Photo ${index + 1} of ${total}`}>
      <ZoomImage
        key={id}
        src={src}
        alt={photo.description ?? 'Farm photo'}
        width={photo.width}
        height={photo.height}
        onSwipe={(dir) => {
          if (dir === 'left' && older) go(older)
          if (dir === 'right' && newer) go(newer)
        }}
      />

      <div className="lb-top">
        <span className="lb-count">
          {index + 1} <span>/</span> {total}
        </span>
        <span className="lb-actions">
          {'share' in navigator && (
            <button type="button" onClick={share} aria-label="Share photo">
              <Icon name="share" />
            </button>
          )}
          <a className="lb-button" href={src} download={fileName} aria-label="Download photo">
            <Icon name="download" />
          </a>
          <button type="button" aria-pressed={info} onClick={() => setInfo(!info)} aria-label="Photo details">
            <Icon name="info" />
          </button>
          <button type="button" onClick={close} aria-label="Close">
            <Icon name="close" />
          </button>
        </span>
      </div>

      {newer && (
        <button type="button" className="lb-arrow prev" onClick={() => go(newer)} aria-label="Newer photo">
          <Icon name="prev" />
        </button>
      )}
      {older && (
        <button type="button" className="lb-arrow next" onClick={() => go(older)} aria-label="Older photo">
          <Icon name="next" />
        </button>
      )}

      {(note || (loaded && !full.url)) && (
        <p className="lb-note" role="status">
          {note || 'Showing the small preview: the full photo appears once the phone that took it has synced.'}
        </p>
      )}

      {!info && photo.description && <p className="lb-caption">{photo.description}</p>}

      <button type="button" className="lb-grid" onClick={close} aria-label="Back to all photos">
        <Icon name="grid" />
      </button>

      {info && (
        <div className="lb-info">
          <div className="lb-info-head">
            <strong>Details</strong>
            <button type="button" className="quiet small" onClick={() => setInfo(false)}>
              Done
            </button>
          </div>
          <small>
            Added {formatDateTime(photo.addedAt)}
            {photo.by && ` by ${photo.by}`}
            {photo.width ? ` · ${photo.width} × ${photo.height}` : ''}
          </small>
          <DescriptionEditor key={id} photo={photo} />
          {/* Only owners can remove photos; helpers can add and describe them. */}
          <RemovePhoto key={`rm-${id}`} id={id} onRemoved={() => (older ? go(older) : newer ? go(newer) : close())} />
        </div>
      )}
    </div>
  )
}

function DescriptionEditor({ photo }: { photo: Photo }) {
  const [text, setText] = useState(photo.description ?? '')
  const [saved, setSaved] = useState(false)
  const changed = text.trim() !== (photo.description ?? '')
  return (
    <form
      className="viewer-description"
      onSubmit={async (e) => {
        e.preventDefault()
        await setPhotoDescription(photo.id!, text)
        setSaved(true)
      }}
    >
      <label className="field">
        <span className="field-label">Description</span>
        <textarea
          rows={2}
          value={text}
          placeholder="What’s in this photo? (optional)"
          onChange={(e) => {
            setText(e.target.value)
            setSaved(false)
          }}
        />
      </label>
      {changed && (
        <button type="submit" className="primary small">
          Save description
        </button>
      )}
      {saved && !changed && (
        <small className="ok-text" role="status">
          Saved.
        </small>
      )}
    </form>
  )
}

function RemovePhoto({ id, onRemoved }: { id: string; onRemoved: () => void }) {
  const [confirming, setConfirming] = useState(false)
  const helper = useIsHelper()
  if (helper) return <small>Only the farm owner can remove photos.</small>
  if (!confirming)
    return (
      <button type="button" className="quiet small" onClick={() => setConfirming(true)}>
        Remove photo
      </button>
    )
  return (
    <span className="confirm-remove viewer-remove">
      <span>Remove this photo for everyone on the farm?</span>
      <button
        type="button"
        className="danger small"
        onClick={async () => {
          onRemoved()
          await removePhoto(id)
        }}
      >
        Yes, remove
      </button>
      <button type="button" className="quiet small" onClick={() => setConfirming(false)}>
        Keep
      </button>
    </span>
  )
}
