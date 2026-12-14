/** Unit tests for the NavSidebar organism. */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { NavSidebar, type NavSidebarProps } from './NavSidebar'

const ITEMS: NavSidebarProps['items'] = [
  { to: '/dashboard', label: 'Monitoreo en vivo', icon: 'map' },
  { to: '/analysis', label: 'Análisis histórico', icon: 'chart' },
  { to: '/reports', label: 'Reportes', icon: 'file' },
]

function renderSidebar(overrides: Partial<NavSidebarProps> = {}) {
  const props: NavSidebarProps = {
    logoLabel: 'Colbits',
    navLabel: 'Navegación principal',
    sectionLabel: 'Menú',
    items: ITEMS,
    user: { name: 'Monica Castellanos', roleLabel: 'Operador de red' },
    logoutLabel: 'Cerrar sesión',
    onLogout: vi.fn(),
    ...overrides,
  }
  render(
    <MemoryRouter initialEntries={['/dashboard']}>
      <NavSidebar {...props} />
    </MemoryRouter>
  )
  return props
}

describe('NavSidebar', () => {
  it('renders the logo, the labelled navigation and every item', () => {
    // Arrange & Act
    renderSidebar()

    // Assert
    expect(screen.getByRole('img', { name: 'Colbits' })).toBeInTheDocument()
    const nav = screen.getByRole('navigation', { name: 'Navegación principal' })
    expect(within(nav).getByText('Menú')).toBeInTheDocument()
    expect(within(nav).getAllByRole('link')).toHaveLength(ITEMS.length)
  })

  it('highlights the item of the current route', () => {
    renderSidebar()

    expect(screen.getByRole('link', { name: 'Monitoreo en vivo' })).toHaveAttribute(
      'aria-current',
      'page'
    )
    expect(screen.getByRole('link', { name: 'Reportes' })).not.toHaveAttribute('aria-current')
  })

  it('shows the signed-in user with name and role', () => {
    renderSidebar()

    expect(screen.getByRole('img', { name: 'Monica Castellanos' })).toBeInTheDocument()
    expect(screen.getByText('Operador de red')).toBeInTheDocument()
  })

  it('calls onLogout when the logout button is pressed', async () => {
    const props = renderSidebar()

    await userEvent.click(screen.getByRole('button', { name: 'Cerrar sesión' }))

    expect(props.onLogout).toHaveBeenCalledTimes(1)
  })

  it('hides the user footer when there is no user', () => {
    renderSidebar({ user: null })

    expect(screen.queryByRole('button', { name: 'Cerrar sesión' })).not.toBeInTheDocument()
  })

  it('renders an empty navigation when there are no items', () => {
    renderSidebar({ items: [] })

    const nav = screen.getByRole('navigation')
    expect(within(nav).queryAllByRole('link')).toHaveLength(0)
    expect(within(nav).queryByRole('list')).not.toBeInTheDocument()
  })

  it('renders a closable modal navigation drawer on mobile', async () => {
    const onClose = vi.fn()
    renderSidebar({ isMobile: true, isMobileOpen: true, closeLabel: 'Cerrar menú', onClose })

    expect(screen.getByRole('dialog', { name: 'Navegación principal' })).toHaveAttribute(
      'aria-modal',
      'true'
    )
    expect(document.activeElement).toBe(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Cerrar menú' })
    )
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Cerrar menú' })
    )
    expect(onClose).toHaveBeenCalledOnce()
    await userEvent.keyboard('{Escape}')
    expect(onClose).toHaveBeenCalledTimes(2)
  })

  describe('collapsible (SCRUM-215)', () => {
    const collapseProps = { collapseLabel: 'Contraer menú', expandLabel: 'Expandir menú' }

    it('calls onToggleCollapse from the collapse button of the expanded sidebar', async () => {
      const onToggleCollapse = vi.fn()
      renderSidebar({ ...collapseProps, onToggleCollapse })

      const toggle = screen.getByRole('button', { name: 'Contraer menú' })
      expect(toggle).toHaveAttribute('aria-expanded', 'true')
      await userEvent.click(toggle)

      expect(onToggleCollapse).toHaveBeenCalledOnce()
    })

    it('keeps every link and the user reachable by name when collapsed, without the logo', () => {
      renderSidebar({ ...collapseProps, onToggleCollapse: vi.fn(), isCollapsed: true })

      expect(screen.getByRole('button', { name: 'Expandir menú' })).toHaveAttribute(
        'aria-expanded',
        'false'
      )
      expect(screen.queryByRole('img', { name: 'Colbits' })).not.toBeInTheDocument()
      expect(screen.getByRole('link', { name: 'Reportes' })).toHaveAttribute('title', 'Reportes')
      expect(screen.getByText('Operador de red')).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Cerrar sesión' })).toBeInTheDocument()
    })

    it('ignores the collapsed state and hides the toggle on mobile', () => {
      renderSidebar({
        ...collapseProps,
        onToggleCollapse: vi.fn(),
        isCollapsed: true,
        isMobile: true,
        isMobileOpen: true,
      })

      expect(screen.getByRole('img', { name: 'Colbits' })).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Expandir menú' })).not.toBeInTheDocument()
      expect(screen.getByRole('link', { name: 'Reportes' })).not.toHaveAttribute('title')
    })
  })

  describe('resizable by dragging its edge', () => {
    const resizeProps = { resizeLabel: 'Ajustar ancho del menú' }
    const captureMethods = [
      'setPointerCapture',
      'releasePointerCapture',
      'hasPointerCapture',
    ] as const
    const original = captureMethods.map((name) => HTMLElement.prototype[name])

    // jsdom has neither PointerEvent nor pointer capture; the sidebar's left edge is at x = 0 there.
    beforeEach(() => {
      vi.stubGlobal(
        'PointerEvent',
        class extends MouseEvent {
          readonly pointerId: number
          constructor(type: string, init: PointerEventInit = {}) {
            super(type, init)
            this.pointerId = init.pointerId ?? 0
          }
        }
      )
      HTMLElement.prototype.setPointerCapture = vi.fn()
      HTMLElement.prototype.releasePointerCapture = vi.fn()
      HTMLElement.prototype.hasPointerCapture = vi.fn(() => true)
    })
    afterEach(() => {
      vi.unstubAllGlobals()
      captureMethods.forEach((name, index) => {
        Object.assign(HTMLElement.prototype, { [name]: original[index] })
      })
    })

    function drag(handle: HTMLElement, toX: number) {
      fireEvent.pointerDown(handle, { button: 0, pointerId: 1, clientX: 240 })
      fireEvent.pointerMove(handle, { pointerId: 1, clientX: toX })
      fireEvent.pointerUp(handle, { pointerId: 1, clientX: toX })
    }

    it('follows the pointer within the allowed widths', () => {
      const onResize = vi.fn()
      renderSidebar({ ...resizeProps, onResize, onToggleCollapse: vi.fn(), width: 240 })
      const handle = screen.getByRole('separator', { name: 'Ajustar ancho del menú' })
      expect(handle).toHaveAttribute('aria-valuenow', '240')

      drag(handle, 320)
      expect(onResize).toHaveBeenLastCalledWith(320)
      drag(handle, 900)
      expect(onResize).toHaveBeenLastCalledWith(400)
    })

    it('collapses when dragged far left, and expands when dragged out of the rail', () => {
      const onToggleCollapse = vi.fn()
      const onResize = vi.fn()
      renderSidebar({ ...resizeProps, onResize, onToggleCollapse })

      drag(screen.getByRole('separator'), 60)

      expect(onToggleCollapse).toHaveBeenCalledOnce()
      expect(onResize).not.toHaveBeenCalled()
    })

    it('toggles on double click and resizes with the arrow keys', async () => {
      const onToggleCollapse = vi.fn()
      const onResize = vi.fn()
      renderSidebar({ ...resizeProps, onResize, onToggleCollapse, width: 240 })
      const handle = screen.getByRole('separator')

      await userEvent.dblClick(handle)
      expect(onToggleCollapse).toHaveBeenCalledOnce()

      handle.focus()
      await userEvent.keyboard('{ArrowRight}')
      expect(onResize).toHaveBeenLastCalledWith(256)
      await userEvent.keyboard('{ArrowLeft}')
      expect(onResize).toHaveBeenLastCalledWith(224)
    })

    it('collapses with the left arrow at the minimum width', async () => {
      const onToggleCollapse = vi.fn()
      renderSidebar({ ...resizeProps, onResize: vi.fn(), onToggleCollapse, width: 200 })

      screen.getByRole('separator').focus()
      await userEvent.keyboard('{ArrowLeft}')

      expect(onToggleCollapse).toHaveBeenCalledOnce()
    })

    it('has no handle on mobile', () => {
      renderSidebar({
        ...resizeProps,
        onResize: vi.fn(),
        onToggleCollapse: vi.fn(),
        isMobile: true,
        isMobileOpen: true,
      })

      expect(screen.queryByRole('separator')).not.toBeInTheDocument()
    })
  })
})
