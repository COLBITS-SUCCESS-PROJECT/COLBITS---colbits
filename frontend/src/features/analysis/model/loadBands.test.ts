/** Unit — load band of each transformer, the distribution card and the threshold marks (F-71). */
import { describe, it, expect } from 'vitest'
import { isAboveThreshold, loadBandOf, loadDistribution } from './loadBands'
import type { TransformerPeaks } from './transformers.types'

const OVERLOAD = 90

function transformer(id: string, loadPercent: number | null, hasData = true): TransformerPeaks {
  return { id, hasData, loadPercent, voltageUnbalancePercent: null, currentUnbalancePercent: null }
}

describe('loadBandOf', () => {
  it('puts a peak under 50 % in the optimal band', () => {
    expect(loadBandOf(0, OVERLOAD)).toBe('OPTIMAL')
    expect(loadBandOf(49.99, OVERLOAD)).toBe('OPTIMAL')
  })

  it('puts a peak from 50 % up to the overload threshold, both included, in the high band', () => {
    expect(loadBandOf(50, OVERLOAD)).toBe('HIGH')
    expect(loadBandOf(90, OVERLOAD)).toBe('HIGH')
  })

  it('counts only a peak strictly above the threshold as an overload, like the backend alert', () => {
    expect(loadBandOf(90.01, OVERLOAD)).toBe('OVERLOAD')
    expect(loadBandOf(85, 80)).toBe('OVERLOAD')
  })
})

describe('loadDistribution', () => {
  it('counts each transformer in the band of its peak load, with shares that add up to 100', () => {
    const distribution = loadDistribution(
      [
        transformer('T1', 104),
        transformer('T2', 72.4),
        transformer('T3', 50),
        transformer('T4', 31),
        transformer('T5', 12.5),
        transformer('T6', 49.9),
        transformer('T7', 61),
      ],
      OVERLOAD
    )

    expect(distribution.counts).toEqual({ OPTIMAL: 3, HIGH: 3, OVERLOAD: 1 })
    expect(distribution.shares).toEqual({ OPTIMAL: 43, HIGH: 43, OVERLOAD: 14 })
    expect(distribution.withoutLoad).toBe(0)
  })

  it('leaves transformers without a load reading out of the bands and counts them apart', () => {
    const distribution = loadDistribution(
      [transformer('T1', 95), transformer('T2', null, false), transformer('T3', null)],
      OVERLOAD
    )

    expect(distribution.counts).toEqual({ OPTIMAL: 0, HIGH: 0, OVERLOAD: 1 })
    expect(distribution.shares).toEqual({ OPTIMAL: 0, HIGH: 0, OVERLOAD: 100 })
    expect(distribution.withoutLoad).toBe(2)
  })
})

describe('isAboveThreshold', () => {
  it('is true only strictly above a configured threshold', () => {
    expect(isAboveThreshold(2.04, 2)).toBe(true)
    expect(isAboveThreshold(2, 2)).toBe(false)
  })

  it('is never true without a value or without a threshold (TD-10)', () => {
    expect(isAboveThreshold(null, 2)).toBe(false)
    expect(isAboveThreshold(18.3, null)).toBe(false)
  })
})
