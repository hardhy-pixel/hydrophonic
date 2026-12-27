import { useState, type ChangeEvent } from 'react'
import type { Variety } from './db'
import { removeVarietyPhoto, setVarietyPhoto } from './photos'
import { ErrorText } from './ui'

/** The variety's photo on a batch page: add, change or remove it. All batches of the variety share it. */
export function VarietyPhoto({ variety }: { variety: Variety }) {
  const [busy, setBusy] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [error, setError] = useState('')

  async function pick(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = '' // the same photo can be picked again later
    if (!file) return
    setBusy(true)
    setError('')
    try {
      await setVarietyPhoto(variety.id!, file)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="variety-photo">
      {variety.photo && <img src={variety.photo} alt={variety.name} />}
      <div className="buttons">
        <label className="button file-button">
          {busy ? 'Saving…' : variety.photo ? 'Change photo' : `+ Add photo of ${variety.name}`}
          <input type="file" accept="image/*" disabled={busy} onChange={pick} />
        </label>
        {variety.photo && !confirming && (
          <button type="button" className="quiet" onClick={() => setConfirming(true)}>
            Remove photo
          </button>
        )}
        {variety.photo && confirming && (
          <>
            <button
              type="button"
              className="danger"
              onClick={async () => {
                await removeVarietyPhoto(variety.id!)
                setConfirming(false)
              }}
            >
              Yes, remove
            </button>
            <button type="button" className="quiet" onClick={() => setConfirming(false)}>
              Keep
            </button>
          </>
        )}
      </div>
      <small className="muted">Shown on every {variety.name} batch.</small>
      <ErrorText>{error}</ErrorText>
    </div>
  )
}
