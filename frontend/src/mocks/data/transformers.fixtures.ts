/**
 * SMAC load and imbalance readings of the mock service (GET /history/transformers · SCRUM-323). Every node of
 * nodes.fixtures.ts with a transformer gets four repeatable readings per Bogotá day, shaped by its state on
 * the map: the NORMAL ones peak under 50 %, the WARNING ones in the high band, the CRITICAL one above the
 * 90 % overload and 2 % voltage-imbalance thresholds, and the INACTIVE one sends nothing, so the cards have
 * every case to show.
 */
import type { NodeStateDto } from '@/features/dashboard/api/nodes.dto'
import { NODE_FIXTURES } from './nodes.fixtures'

export interface SmacReadingFixture {
  /** ISO instant. */
  recordedAt: string
  loadPercent: number
  vufPercent: number
  cufPercent: number
}

export interface TransformerFixture {
  /** Stable transformer identifier, as in the node detail fixture (`ND04821A07-T1`). */
  id: string
  node: string
  state: NodeStateDto
}

type Range = readonly [min: number, max: number]

/** Range of each value by the transformer's state on the map; an INACTIVE transformer has no readings. */
const PROFILES: Partial<Record<NodeStateDto, { load: Range; vuf: Range; cuf: Range }>> = {
  NORMAL: { load: [18, 46], vuf: [0, 1.6], cuf: [0, 9] },
  WARNING: { load: [48, 88], vuf: [0.2, 1.9], cuf: [2, 14] },
  CRITICAL: { load: [62, 104], vuf: [0.6, 2.8], cuf: [4, 18] },
}
/** Bogotá hours of the daily readings. */
const READING_HOURS = ['00', '06', '12', '18']
const BOGOTA_OFFSET = '-05:00'
const HASH_PRIME = 2_246_822_519
const STEPS = 10_000
/** SMAC percentages are stored with two decimals. */
const DECIMALS = 100

/** Repeatable pseudo-random number for one text and salt. */
function hashOf(text: string, salt: number): number {
  let value = salt
  for (const char of text) value = Math.imul(value ^ char.charCodeAt(0), HASH_PRIME) >>> 0
  return value
}

function valueIn([min, max]: Range, hash: number): number {
  return Math.round((min + ((hash % (STEPS + 1)) / STEPS) * (max - min)) * DECIMALS) / DECIMALS
}

/** One transformer per node that has one, in the order of the node fixtures. */
export const TRANSFORMER_FIXTURES: TransformerFixture[] = NODE_FIXTURES.flatMap((node) =>
  node.transformer_state
    ? [{ id: `${node.name}-T1`, node: node.name, state: node.transformer_state }]
    : []
)

/** The readings of `transformer` on the Bogotá calendar day `day` (YYYY-MM-DD). */
export function smacReadingsOf(transformer: TransformerFixture, day: string): SmacReadingFixture[] {
  const profile = PROFILES[transformer.state]
  if (!profile) return []
  return READING_HOURS.map((hour, index) => {
    const key = `${transformer.id}:${day}:${index}`
    return {
      recordedAt: new Date(`${day}T${hour}:00:00${BOGOTA_OFFSET}`).toISOString(),
      loadPercent: valueIn(profile.load, hashOf(key, 1)),
      vufPercent: valueIn(profile.vuf, hashOf(key, 2)),
      cufPercent: valueIn(profile.cuf, hashOf(key, 3)),
    }
  })
}
