/** Whole-number percentage shares of a few counts, for the donut legends of the historical view. */
import { PERCENT } from './history.constants'

/** Rounded shares in `keys` order; the last non-empty key takes the rounding rest so they add up to 100. */
export function wholeShares<K extends string>(
  counts: Readonly<Record<K, number>>,
  keys: readonly K[]
): Record<K, number> {
  const shares = Object.fromEntries(keys.map((key) => [key, 0])) as Record<K, number>
  const total = keys.reduce((sum, key) => sum + counts[key], 0)
  if (total === 0) return shares
  for (const key of keys) shares[key] = Math.round((counts[key] / total) * PERCENT)
  const last = [...keys].reverse().find((key) => counts[key] > 0)
  const rest = PERCENT - keys.reduce((sum, key) => sum + shares[key], 0)
  if (last) shares[last] += rest
  return shares
}
