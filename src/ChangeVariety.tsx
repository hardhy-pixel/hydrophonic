import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { syncBatchTasks } from './batchTasks'
import { db, type Batch, type Variety } from './db'
import { LETTUCE_PRESETS, missingPresets } from './lettuce'

/**
 * Moves one batch to another variety, e.g. when two batches were saved under the same name but one
 * is really mixed lettuce. Renaming in Setup would change every batch; this changes only this one.
 * A lettuce from the list that the farm doesn't have yet is added as a new variety.
 */
export function ChangeVariety({ batch, current }: { batch: Batch; current: Variety }) {
  const varieties = useLiveQuery(() => db.varieties.filter((v) => !v.archived || v.id === current.id).toArray(), [current.id])
  const [open, setOpen] = useState(false)
  const [choice, setChoice] = useState('')
  const [busy, setBusy] = useState(false)
  if (!varieties) return null

  const others = varieties.filter((v) => v.id !== current.id)
  const presets = missingPresets(varieties)

  async function save() {
    if (!choice) return
    setBusy(true)
    try {
      let varietyId = choice
      if (choice.startsWith('preset:')) {
        const p = LETTUCE_PRESETS.find((x) => `preset:${x.key}` === choice)!
        // Same prices as the variety it is split from; change them in Setup.
        varietyId = (await db.varieties.add({
          name: p.name,
          type: p.type,
          daysToTransplant: p.daysToTransplant,
          daysToHarvest: p.daysToHarvest,
          pricePerHead: current.pricePerHead,
          priceSmall: current.priceSmall,
          pricePerKg: current.pricePerKg,
          archived: false,
        }))!
      }
      await db.batches.update(batch.id!, { varietyId })
      await syncBatchTasks(batch.id!) // the ready date may follow the new variety's days
      setOpen(false)
      setChoice('')
    } finally {
      setBusy(false)
    }
  }

  if (!open) {
    return (
      <button type="button" className="quiet small" onClick={() => setOpen(true)}>
        Change variety
      </button>
    )
  }

  return (
    <div className="card form change-variety">
      <label className="field">
        <span className="field-label">Batch #{batch.no} is</span>
        <select value={choice} onChange={(e) => setChoice(e.target.value)} autoFocus>
          <option value="">Choose a variety…</option>
          {others.length > 0 && (
            <optgroup label="Your varieties">
              {others.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </optgroup>
          )}
          {presets.length > 0 && (
            <optgroup label="Add a new one">
              {presets.map((p) => (
                <option key={p.key} value={`preset:${p.key}`}>
                  {p.name}
                </option>
              ))}
            </optgroup>
          )}
        </select>
      </label>
      <p className="note">
        Only this batch changes; other {current.name} batches stay as they are. Orders already sold keep the name they
        were sold under.
      </p>
      <div className="buttons">
        <button type="button" className="primary" disabled={!choice || busy} onClick={save}>
          {busy ? 'Saving…' : 'Save'}
        </button>
        <button type="button" className="quiet" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
    </div>
  )
}
