/** Unit — whole-number shares of the donut legends. */
import { describe, it, expect } from 'vitest'
import { wholeShares } from './wholeShares'

const KEYS = ['A', 'B', 'C'] as const

describe('wholeShares', () => {
  it('rounds each share and gives the rest to the last key with a count', () => {
    expect(wholeShares({ A: 1, B: 1, C: 1 }, KEYS)).toEqual({ A: 33, B: 33, C: 34 })
    expect(wholeShares({ A: 1, B: 2, C: 0 }, KEYS)).toEqual({ A: 33, B: 67, C: 0 })
  })

  it('is all zero when every count is zero', () => {
    expect(wholeShares({ A: 0, B: 0, C: 0 }, KEYS)).toEqual({ A: 0, B: 0, C: 0 })
  })
})
