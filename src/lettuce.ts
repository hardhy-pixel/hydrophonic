import type { Variety, VarietyType } from './db'

/** Common hydroponic lettuces, offered when sowing a batch. Days are typical; change them in Setup. */
export interface LettucePreset {
  key: string
  name: string
  type: VarietyType
  daysToTransplant: number
  daysToHarvest: number
}

export const LETTUCE_PRESETS: LettucePreset[] = [
  { key: 'romaine', name: 'Romaine', type: 'romaine', daysToTransplant: 14, daysToHarvest: 35 },
  { key: 'butterhead', name: 'Butterhead', type: 'butterhead', daysToTransplant: 14, daysToHarvest: 28 },
  { key: 'littlegem', name: 'Little Gem', type: 'romaine', daysToTransplant: 14, daysToHarvest: 30 },
  { key: 'iceberg', name: 'Iceberg', type: 'other', daysToTransplant: 14, daysToHarvest: 45 },
  { key: 'batavia', name: 'Batavia', type: 'other', daysToTransplant: 14, daysToHarvest: 35 },
  { key: 'greenoak', name: 'Green oak leaf', type: 'oakleaf', daysToTransplant: 14, daysToHarvest: 28 },
  { key: 'redoak', name: 'Red oak leaf', type: 'oakleaf', daysToTransplant: 14, daysToHarvest: 28 },
  { key: 'lollorosso', name: 'Lollo rosso', type: 'lollo', daysToTransplant: 14, daysToHarvest: 30 },
  { key: 'lollobionda', name: 'Lollo bionda', type: 'lollo', daysToTransplant: 14, daysToHarvest: 30 },
  { key: 'greenleaf', name: 'Green leaf', type: 'other', daysToTransplant: 14, daysToHarvest: 28 },
  { key: 'redleaf', name: 'Red leaf', type: 'other', daysToTransplant: 14, daysToHarvest: 30 },
  { key: 'mix', name: 'Mixed lettuce', type: 'other', daysToTransplant: 14, daysToHarvest: 30 },
]

const norm = (s: string) => s.toLowerCase().replace(/[^a-z]/g, '')

/** Presets the farm doesn't have yet ("romain" counts as Romaine, "mix" as Mixed lettuce). */
export function missingPresets(varieties: Variety[]): LettucePreset[] {
  const have = varieties.map((v) => norm(v.name)).filter((n) => n.length >= 3)
  return LETTUCE_PRESETS.filter((p) => {
    const n = norm(p.name)
    return !have.some((h) => h === n || h === p.key || n.startsWith(h) || h.startsWith(n))
  })
}
