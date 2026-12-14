/**
 * Widths of the desktop sidebar and what a drag of its edge means. Pure, so the drag and the
 * keyboard share one rule and it can be tested without a DOM.
 */

/** Icons-only rail (Tailwind `w-20`). */
export const SIDEBAR_COLLAPSED_WIDTH = 80
export const SIDEBAR_MIN_WIDTH = 200
export const SIDEBAR_MAX_WIDTH = 400
/** Figma width (Tailwind `w-60`). */
export const SIDEBAR_DEFAULT_WIDTH = 240
/** Released left of this, the sidebar snaps to the rail: halfway between the rail and the minimum. */
export const SIDEBAR_COLLAPSE_THRESHOLD = (SIDEBAR_COLLAPSED_WIDTH + SIDEBAR_MIN_WIDTH) / 2
/** One arrow key press on the resize handle. */
export const SIDEBAR_KEYBOARD_STEP = 16

export function clampSidebarWidth(width: number): number {
  if (!Number.isFinite(width)) return SIDEBAR_DEFAULT_WIDTH
  return Math.round(Math.min(SIDEBAR_MAX_WIDTH, Math.max(SIDEBAR_MIN_WIDTH, width)))
}

export interface SidebarDragResult {
  isCollapsed: boolean
  /** Width of the expanded sidebar (the minimum when the drag collapses it). */
  width: number
}

/** The sidebar edge is `pointerOffset` px from the sidebar's left side. */
export function resolveSidebarDrag(pointerOffset: number): SidebarDragResult {
  if (pointerOffset < SIDEBAR_COLLAPSE_THRESHOLD) {
    return { isCollapsed: true, width: SIDEBAR_MIN_WIDTH }
  }
  return { isCollapsed: false, width: clampSidebarWidth(pointerOffset) }
}
