import type { Grade, Variety } from './db'
import { newDraft, type ItemDraft } from './itemDrafts'

export function ItemsEditor({
  drafts,
  setDrafts,
  varieties,
}: {
  drafts: ItemDraft[]
  setDrafts: (d: ItemDraft[]) => void
  varieties: Variety[]
}) {
  const update = (i: number, patch: Partial<ItemDraft>) =>
    setDrafts(drafts.map((d, j) => (j === i ? { ...d, ...patch } : d)))

  return (
    <div className="items">
      {drafts.map((d, i) => (
        <div className="items-row" key={i}>
          <select
            className="items-variety"
            aria-label="Variety"
            value={d.varietyId}
            onChange={(e) => {
              const v = varieties.find((x) => x.id === Number(e.target.value))
              update(i, { varietyId: Number(e.target.value), price: v?.pricePerHead ? String(v.pricePerHead) : d.price })
            }}
          >
            {varieties.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
          </select>
          <label>
            <span>Grade</span>
            <select value={d.grade} onChange={(e) => update(i, { grade: e.target.value as Grade })}>
              <option value="A">A</option>
              <option value="B">B</option>
            </select>
          </label>
          <label>
            <span>Heads</span>
            <input inputMode="numeric" value={d.qty} onChange={(e) => update(i, { qty: e.target.value })} />
          </label>
          <label>
            <span>Price / head</span>
            <input inputMode="decimal" value={d.price} onChange={(e) => update(i, { price: e.target.value })} />
          </label>
          <button
            type="button"
            className="quiet"
            aria-label="Remove line"
            onClick={() => setDrafts(drafts.filter((_, j) => j !== i))}
            disabled={drafts.length === 1}
          >
            ✕
          </button>
        </div>
      ))}
      <button type="button" onClick={() => setDrafts([...drafts, newDraft(varieties)])}>
        + Line
      </button>
    </div>
  )
}
