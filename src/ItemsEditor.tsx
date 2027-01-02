import type { Grade, Variety } from './db'
import { draftPrice, newDraft, type ItemDraft } from './itemDrafts'
import { parseNum } from './logic'
import { GRADE_LABEL, headsForKg, type SaleUnit } from './pricing'
import { useIsHelper } from './sync'

export function ItemsEditor({
  drafts,
  setDrafts,
  varieties,
}: {
  drafts: ItemDraft[]
  setDrafts: (d: ItemDraft[]) => void
  varieties: Variety[]
}) {
  // Helpers don't see prices: each line takes the variety's price, set by the owner in Setup.
  const helper = useIsHelper()
  const update = (i: number, patch: Partial<ItemDraft>) =>
    setDrafts(drafts.map((d, j) => (j === i ? { ...d, ...patch } : d)))
  // Changing variety, size or unit starts the price again from the variety's price for that choice.
  const repriced = (d: ItemDraft, patch: Partial<ItemDraft>): Partial<ItemDraft> => {
    const next = { ...d, ...patch }
    const v = varieties.find((x) => x.id === next.varietyId)
    return { ...patch, price: draftPrice(v, next.grade, next.unit) || d.price }
  }

  return (
    <div className="items">
      {drafts.map((d, i) => {
        const v = varieties.find((x) => x.id === d.varietyId)
        const kg = d.unit === 'kg' ? parseNum(d.qty) : undefined
        return (
          <div className={`items-row${helper ? ' no-price' : ''}`} key={i}>
            <select
              className="items-variety"
              aria-label="Variety"
              value={d.varietyId}
              onChange={(e) => update(i, repriced(d, { varietyId: e.target.value }))}
            >
              {varieties.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </select>
            <label>
              <span>Size</span>
              <select value={d.grade} onChange={(e) => update(i, repriced(d, { grade: e.target.value as Grade }))}>
                <option value="A">{GRADE_LABEL.A}</option>
                <option value="B">{GRADE_LABEL.B}</option>
              </select>
            </label>
            <label>
              <span>Sold by</span>
              <select value={d.unit} onChange={(e) => update(i, repriced(d, { unit: e.target.value as SaleUnit }))}>
                <option value="head">Head</option>
                <option value="kg">Kg</option>
              </select>
            </label>
            <label>
              <span>{d.unit === 'kg' ? 'Kg' : 'Heads'}</span>
              <input
                inputMode={d.unit === 'kg' ? 'decimal' : 'numeric'}
                value={d.qty}
                onChange={(e) => update(i, { qty: e.target.value })}
              />
            </label>
            {!helper && (
              <label>
                <span>Price / {d.unit === 'kg' ? 'kg' : 'head'} (MVR)</span>
                <input inputMode="decimal" value={d.price} onChange={(e) => update(i, { price: e.target.value })} />
              </label>
            )}
            <button
              type="button"
              className="quiet"
              aria-label="Remove line"
              onClick={() => setDrafts(drafts.filter((_, j) => j !== i))}
              disabled={drafts.length === 1}
            >
              ✕
            </button>
            {v && kg !== undefined && kg > 0 && (
              <small className="items-hint">
                About {headsForKg(v, d.grade, kg)} heads will be cut for {kg} kg.
              </small>
            )}
          </div>
        )
      })}
      <button type="button" onClick={() => setDrafts([...drafts, newDraft(varieties)])}>
        + Line
      </button>
    </div>
  )
}
