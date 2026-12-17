import { useEffect, useState } from 'react'
import type { Tone } from './ui'

/** Current time, refreshed every minute, so "due by 10:00" and "overdue" stay correct on an open screen. */
export function useNow(intervalMs = 60_000): Date {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), intervalMs)
    return () => clearInterval(t)
  }, [intervalMs])
  return now
}

export const STAGE_TONE: Record<string, Tone> = {
  Sown: 'info',
  Growing: 'muted',
  'Ready to sell': 'ok',
  Selling: 'ok',
  Finished: 'muted',
  Failed: 'bad',
}
