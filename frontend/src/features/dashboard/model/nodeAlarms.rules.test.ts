/** Tests for the inactivity totals of the Alarm history tab of the node view (F-43, F-74). */
import { describe, it, expect } from 'vitest'
import {
  clipPeriod,
  deviceInactivityMinutes,
  mergeIntervals,
  nodeInactivityMinutes,
} from './nodeAlarms.rules'
import type { NodeDeviceInactivity, TimeRange } from './nodeAlarms.types'

const at = (hhmm: string) => new Date(`2026-10-02T${hhmm}:00Z`)
const RANGE: TimeRange = { from: at('00:00'), to: at('23:00') }

const device = (
  deviceId: string,
  periods: [string, string | null][],
  kind: NodeDeviceInactivity['kind'] = 'FALCON'
): NodeDeviceInactivity => ({
  deviceId,
  sourceId: `${deviceId}-src`,
  kind,
  periods: periods.map(([start, end]) => ({
    start: at(start),
    end: end === null ? null : at(end),
  })),
})

describe('clipPeriod', () => {
  it('cuts a period to the range and runs an open one until the end of the range', () => {
    expect(
      clipPeriod({ start: new Date('2026-10-01T22:00:00Z'), end: at('02:00') }, RANGE)
    ).toEqual([RANGE.from.getTime(), at('02:00').getTime()])
    expect(clipPeriod({ start: at('20:00'), end: null }, RANGE)).toEqual([
      at('20:00').getTime(),
      RANGE.to.getTime(),
    ])
  })

  it('gives null for a period outside the range', () => {
    expect(
      clipPeriod({ start: new Date('2026-10-01T10:00:00Z'), end: at('00:00') }, RANGE)
    ).toBeNull()
  })
})

describe('mergeIntervals', () => {
  it('merges overlapping and touching intervals, whatever their order', () => {
    expect(
      mergeIntervals([
        [10, 20],
        [1, 3],
        [15, 30],
        [3, 5],
        [40, 50],
      ])
    ).toEqual([
      [1, 5],
      [10, 30],
      [40, 50],
    ])
  })

  it('keeps an interval contained in another one inside it', () => {
    expect(
      mergeIntervals([
        [0, 100],
        [20, 30],
      ])
    ).toEqual([[0, 100]])
  })

  it('does not modify its input', () => {
    const input: [number, number][] = [
      [5, 10],
      [0, 6],
    ]
    mergeIntervals(input)
    expect(input).toEqual([
      [5, 10],
      [0, 6],
    ])
  })
})

describe('deviceInactivityMinutes (F-43)', () => {
  it('adds the disjoint silences of a device inside the range', () => {
    const falcon = device('1301', [
      ['01:00', '06:00'],
      ['08:00', '11:00'],
      ['21:00', null],
    ])

    expect(deviceInactivityMinutes(falcon, RANGE)).toBe((5 + 3 + 2) * 60)
  })
})

describe('nodeInactivityMinutes (F-74)', () => {
  it('counts the overlap of two devices once: the union, not the sum', () => {
    const falcon = device('1301', [['10:00', '14:00']])
    const smac = device('2201', [['12:00', '16:00']], 'SMAC')

    expect(nodeInactivityMinutes([falcon, smac], RANGE)).toBe(6 * 60)
  })

  it('adds the silences that do not overlap', () => {
    const falcon = device('1301', [['01:00', '02:00']])
    const smac = device('2201', [['03:00', '05:00']], 'SMAC')

    expect(nodeInactivityMinutes([falcon, smac], RANGE)).toBe(3 * 60)
  })

  it('does not count a silence contained in another one', () => {
    const falcon = device('1301', [['06:00', '18:00']])
    const other = device('1302', [['09:00', '10:00']])

    expect(nodeInactivityMinutes([falcon, other], RANGE)).toBe(12 * 60)
  })

  it('clips to the range before merging, open silences included', () => {
    const falcon = device('1301', [['20:00', null]])
    const smac = device('2201', [['22:00', null]], 'SMAC')

    expect(nodeInactivityMinutes([falcon, smac], RANGE)).toBe(3 * 60)
  })

  it('is zero without devices or silences', () => {
    expect(nodeInactivityMinutes([], RANGE)).toBe(0)
    expect(nodeInactivityMinutes([device('1301', [])], RANGE)).toBe(0)
  })
})
