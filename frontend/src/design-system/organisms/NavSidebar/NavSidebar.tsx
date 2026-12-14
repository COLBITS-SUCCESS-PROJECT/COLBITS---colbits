/**
 * NavSidebar organism — fixed navy sidebar with logo, main navigation and user footer (Figma: Sidebar).
 * On desktop its right edge can be dragged to resize it or snap it to the icons-only rail (not in Figma).
 */
import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import { IconButton, Logo, type IconName } from '@/design-system/atoms'
import { NavItem, UserSummary } from '@/design-system/molecules'
import { cn } from '@/utils/cn'
import {
  SIDEBAR_COLLAPSED_WIDTH,
  SIDEBAR_DEFAULT_WIDTH,
  SIDEBAR_KEYBOARD_STEP,
  SIDEBAR_MAX_WIDTH,
  SIDEBAR_MIN_WIDTH,
  clampSidebarWidth,
  resolveSidebarDrag,
} from './sidebarWidth'

export interface NavSidebarItem {
  to: string
  label: string
  icon: IconName
  end?: boolean
}

export interface NavSidebarUser {
  name: string
  roleLabel: string
  avatarUrl?: string
}

export interface NavSidebarProps {
  /** Logo alt text. */
  logoLabel: string
  /** Accessible name of the <nav> landmark. */
  navLabel: string
  /** Visible section heading above the links (Figma: "MENU"). */
  sectionLabel: string
  items: NavSidebarItem[]
  /** Signed-in user. When null, the user footer is hidden. */
  user: NavSidebarUser | null
  logoutLabel: string
  onLogout: () => void
  /** Shown with `onChangePassword` in the user footer (F-05). */
  changePasswordLabel?: string
  onChangePassword?: () => void
  closeLabel?: string
  isMobile?: boolean
  isMobileOpen?: boolean
  onClose?: () => void
  /** Desktop only: icons-only rail. Ignored on mobile, where the sidebar is a drawer. */
  isCollapsed?: boolean
  /** Shown with `onToggleCollapse`: accessible names of the collapse / expand button. */
  collapseLabel?: string
  expandLabel?: string
  onToggleCollapse?: () => void
  /** Desktop width of the expanded sidebar in px (200–400). */
  width?: number
  /**
   * Shown with `resizeLabel` and `onToggleCollapse`: a handle on the right edge that resizes the
   * sidebar by drag or arrow keys; dragging it far left collapses it, double click toggles it.
   */
  onResize?: (width: number) => void
  resizeLabel?: string
}

export function NavSidebar({
  logoLabel,
  navLabel,
  sectionLabel,
  items,
  user,
  logoutLabel,
  onLogout,
  changePasswordLabel,
  onChangePassword,
  closeLabel,
  isMobile = false,
  isMobileOpen = true,
  onClose,
  isCollapsed = false,
  collapseLabel,
  expandLabel,
  onToggleCollapse,
  width = SIDEBAR_DEFAULT_WIDTH,
  onResize,
  resizeLabel,
}: NavSidebarProps) {
  const asideRef = useRef<HTMLElement>(null)
  const collapsed = isCollapsed && !isMobile
  const toggleLabel = collapsed ? expandLabel : collapseLabel
  const expandedWidth = clampSidebarWidth(width)
  const canResize = !isMobile && Boolean(onResize && onToggleCollapse && resizeLabel)
  const [isResizing, setIsResizing] = useState(false)
  // Collapsed state as this drag left it: the prop only catches up on the next render.
  const drag = useRef<{ isCollapsed: boolean } | null>(null)

  // While dragging, the resize cursor stays on everywhere and the page text is not selected.
  useEffect(() => {
    if (!isResizing) return
    const { cursor, userSelect } = document.body.style
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
    return () => {
      document.body.style.cursor = cursor
      document.body.style.userSelect = userSelect
    }
  }, [isResizing])

  function startResize(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = { isCollapsed: collapsed }
    setIsResizing(true)
  }

  function moveResize(event: ReactPointerEvent<HTMLDivElement>) {
    const aside = asideRef.current
    if (!drag.current || !aside) return
    const next = resolveSidebarDrag(event.clientX - aside.getBoundingClientRect().left)
    if (next.isCollapsed !== drag.current.isCollapsed) {
      drag.current.isCollapsed = next.isCollapsed
      onToggleCollapse?.()
    }
    if (!next.isCollapsed) onResize?.(next.width)
  }

  function endResize(event: ReactPointerEvent<HTMLDivElement>) {
    if (!drag.current) return
    drag.current = null
    setIsResizing(false)
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
  }

  function resizeWithKeyboard(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Enter') {
      event.preventDefault()
      onToggleCollapse?.()
    } else if (event.key === 'ArrowRight') {
      event.preventDefault()
      if (collapsed) onToggleCollapse?.()
      else onResize?.(clampSidebarWidth(expandedWidth + SIDEBAR_KEYBOARD_STEP))
    } else if (event.key === 'ArrowLeft' && !collapsed) {
      event.preventDefault()
      if (expandedWidth <= SIDEBAR_MIN_WIDTH) onToggleCollapse?.()
      else onResize?.(clampSidebarWidth(expandedWidth - SIDEBAR_KEYBOARD_STEP))
    }
  }

  useEffect(() => {
    if (!isMobile || !isMobileOpen || !onClose) return
    const closeDrawer = onClose

    const previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null
    const getFocusableElements = () =>
      asideRef.current?.querySelectorAll<HTMLElement>('a[href], button:not([disabled])')
    const focusableElements = getFocusableElements()
    const firstElement = focusableElements?.[0]
    const lastElement =
      focusableElements && focusableElements.length > 0
        ? focusableElements[focusableElements.length - 1]
        : undefined
    firstElement?.focus()

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') closeDrawer()
      if (event.key !== 'Tab' || !firstElement || !lastElement) return
      if (event.shiftKey && document.activeElement === firstElement) {
        event.preventDefault()
        lastElement.focus()
      } else if (!event.shiftKey && document.activeElement === lastElement) {
        event.preventDefault()
        firstElement.focus()
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('keydown', handleKeyDown)
      previouslyFocused?.focus()
    }
  }, [isMobile, isMobileOpen, onClose])

  return (
    <>
      {isMobile && isMobileOpen && (
        <button
          type="button"
          aria-label={closeLabel}
          className="fixed inset-0 z-30 bg-bg-overlay/50 md:hidden"
          onClick={onClose}
        />
      )}
      <aside
        aria-hidden={isMobile && !isMobileOpen}
        aria-label={isMobile && isMobileOpen ? navLabel : undefined}
        aria-modal={isMobile && isMobileOpen ? true : undefined}
        role={isMobile && isMobileOpen ? 'dialog' : undefined}
        inert={isMobile && !isMobileOpen}
        ref={asideRef}
        style={{ '--sidebar-width': `${expandedWidth}px` } as CSSProperties}
        className={cn(
          'fixed inset-y-0 left-0 z-40 flex h-dvh w-72 shrink-0 flex-col gap-2 bg-nav-bg px-3 py-4 transition-[transform,width] duration-200 md:sticky md:top-0 md:z-auto md:translate-x-0',
          collapsed ? 'md:w-20' : 'md:w-(--sidebar-width)',
          isMobileOpen ? 'translate-x-0' : '-translate-x-full',
          // The width follows the pointer at once instead of easing behind it.
          isResizing && 'transition-none'
        )}
      >
        {canResize && (
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label={resizeLabel}
            aria-valuemin={SIDEBAR_COLLAPSED_WIDTH}
            aria-valuemax={SIDEBAR_MAX_WIDTH}
            aria-valuenow={collapsed ? SIDEBAR_COLLAPSED_WIDTH : expandedWidth}
            title={resizeLabel}
            tabIndex={0}
            onPointerDown={startResize}
            onPointerMove={moveResize}
            onPointerUp={endResize}
            onPointerCancel={endResize}
            onDoubleClick={onToggleCollapse}
            onKeyDown={resizeWithKeyboard}
            className={cn(
              'absolute inset-y-0 -right-1.5 z-10 flex w-3 cursor-col-resize touch-none justify-center outline-none',
              'after:h-full after:w-0.5 after:bg-transparent after:transition-colors hover:after:bg-nav-item-active focus-visible:after:bg-nav-text-active',
              isResizing && 'after:bg-nav-text-active'
            )}
          />
        )}
        <div
          className={cn(
            'flex items-center py-3',
            collapsed ? 'justify-center px-0' : 'justify-between gap-2 px-4'
          )}
        >
          {!collapsed && <Logo label={logoLabel} className="min-w-0" />}
          {!isMobile && onToggleCollapse && toggleLabel && (
            <IconButton
              icon={collapsed ? 'sidebar-expand' : 'sidebar-collapse'}
              label={toggleLabel}
              title={toggleLabel}
              aria-expanded={!collapsed}
              onClick={onToggleCollapse}
              tone="inverse"
              className="focus-visible:outline-nav-text-active"
            />
          )}
          {closeLabel && onClose && (
            <IconButton
              icon="close"
              label={closeLabel}
              onClick={onClose}
              tone="inverse"
              className="focus-visible:outline-nav-text-active md:hidden"
            />
          )}
        </div>

        <nav aria-label={navLabel} onClick={onClose} className="mt-6 flex flex-col gap-2">
          <p
            className={cn(
              'text-overline leading-tight font-semibold text-nav-section uppercase',
              collapsed && 'sr-only'
            )}
          >
            {sectionLabel}
          </p>
          {items.length > 0 && (
            <ul className="flex flex-col gap-2">
              {items.map((item) => (
                <li key={item.to}>
                  <NavItem
                    to={item.to}
                    label={item.label}
                    icon={item.icon}
                    end={item.end}
                    isCollapsed={collapsed}
                  />
                </li>
              ))}
            </ul>
          )}
        </nav>

        {user && (
          <UserSummary
            className="mt-auto"
            isCollapsed={collapsed}
            name={user.name}
            roleLabel={user.roleLabel}
            avatarUrl={user.avatarUrl}
            logoutLabel={logoutLabel}
            onLogout={onLogout}
            changePasswordLabel={changePasswordLabel}
            onChangePassword={onChangePassword}
          />
        )}
      </aside>
    </>
  )
}
