import { Link } from 'react-router-dom'
import { LeafMark } from './Logo'
import type { Tone } from './ui'

export interface BatchCounts {
  planted: number
  left: number
  sold: number
  damaged: number
}

/**
 * One batch as a card: title, a stage chip, a bar and counts (remaining, sold, damaged, planted),
 * and when it is ready. Used on the Ready and Batches pages. `sellable` keeps the remaining green bright.
 */
export function BatchCard({
  to,
  title,
  photo,
  meta,
  chip,
  tone,
  counts,
  sellable,
  varieties,
  when,
}: {
  to: string
  title: string
  photo?: string | null // null = no photo yet: show the leaf; undefined = no picture at all
  meta?: string
  chip: string
  tone: Tone
  counts?: BatchCounts
  sellable: boolean
  /** For a batch with several varieties: each one with its plants left. */
  varieties?: { name: string; count: number; closed?: boolean }[]
  when?: string
}) {
  return (
    <Link className={`batch-card${sellable ? ' is-ready' : ''}`} to={to}>
      <div className="batch-card-head">
        {photo !== undefined && (
          <span className="batch-photo">{photo ? <img src={photo} alt="" /> : <LeafMark size={36} />}</span>
        )}
        <strong>{title}</strong>
        {meta && <small>{meta}</small>}
        <span className={`batch-chip chip-${tone}`}>{chip}</span>
      </div>
      {varieties && (
        <ul className="batch-varieties">
          {varieties.map((x) => (
            <li key={x.name} className={x.closed ? 'closed' : undefined}>
              <span>{x.name}</span>
              <b>{x.count}</b>
            </li>
          ))}
        </ul>
      )}
      {counts && (
        <>
          <div
            className="batch-bar"
            role="img"
            aria-label={`${counts.left} remaining, ${counts.sold} sold, ${counts.damaged} damaged of ${counts.planted} planted`}
          >
            {counts.left > 0 && <span className="seg remaining" style={{ flexGrow: counts.left }} />}
            {counts.sold > 0 && <span className="seg sold" style={{ flexGrow: counts.sold }} />}
            {counts.damaged > 0 && <span className="seg damaged" style={{ flexGrow: counts.damaged }} />}
          </div>
          <dl className="batch-stats">
            <div>
              <dt>
                <i className="dot remaining" /> Remaining
              </dt>
              <dd>{counts.left}</dd>
            </div>
            <div>
              <dt>
                <i className="dot sold" /> Sold
              </dt>
              <dd>{counts.sold}</dd>
            </div>
            <div>
              <dt>
                <i className="dot damaged" /> Damaged
              </dt>
              <dd>{counts.damaged}</dd>
            </div>
            <div>
              <dt>Planted</dt>
              <dd>{counts.planted}</dd>
            </div>
          </dl>
        </>
      )}
      <div className="batch-when">
        <span>{when}</span>
        <span className="tank-go" aria-hidden="true">
          ›
        </span>
      </div>
    </Link>
  )
}
