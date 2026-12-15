/** Unit tests for the sidebar width rules. */
import { describe, it, expect } from 'vitest'
import {
  SIDEBAR_COLLAPSE_THRESHOLD,
  SIDEBAR_DEFAULT_WIDTH,
  SIDEBAR_MAX_WIDTH,
  SIDEBAR_MIN_WIDTH,
  clampSidebarWidth,
  resolveSidebarDrag,
} from './sidebarWidth'

describe('clampSidebarWidth', () => {
  it('keeps the width between the minimum and the maximum, in whole pixels', () => {
    expect(clampSidebarWidth(100)).toBe(SIDEBAR_MIN_WIDTH)
    expect(clampSidebarWidth(900)).toBe(SIDEBAR_MAX_WIDTH)
    expect(clampSidebarWidth(301.6)).toBe(302)
  })

  it('falls back to the default width for a broken stored value', () => {
    expect(clampSidebarWidth(Number.NaN)).toBe(SIDEBAR_DEFAULT_WIDTH)
  })
})

describe('resolveSidebarDrag', () => {
  it('snaps to the rail left of the threshold', () => {
    expect(resolveSidebarDrag(SIDEBAR_COLLAPSE_THRESHOLD - 1).isCollapsed).toBe(true)
    expect(resolveSidebarDrag(0).isCollapsed).toBe(true)
  })

  it('expands at the minimum width between the threshold and the minimum', () => {
    expect(resolveSidebarDrag(SIDEBAR_COLLAPSE_THRESHOLD)).toEqual({
      isCollapsed: false,
      width: SIDEBAR_MIN_WIDTH,
    })
  })

  it('follows the pointer up to the maximum width', () => {
    expect(resolveSidebarDrag(320)).toEqual({ isCollapsed: false, width: 320 })
    expect(resolveSidebarDrag(1000)).toEqual({ isCollapsed: false, width: SIDEBAR_MAX_WIDTH })
  })
})
