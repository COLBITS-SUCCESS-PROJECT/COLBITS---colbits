/** Tests for the FaultPanel organism (with FaultFilters and FaultList). */
import { describe, it, expect, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import '@/i18n'
import { DEFAULT_FILTERS } from '../../hooks/useLiveMonitoringFilters'
import { selectFaults, type FaultFilters } from '../../model/faultRules'
import { buildLiveMonitoringMock } from '@/mocks/data/liveMonitoring.fixtures'
import { buildInactiveDevicesSnapshot } from '@/mocks/data/inactiveDevices.fixtures'
import { selectInactiveDevices } from '../../model/inactiveDevices.rules'
import { ALL } from '../../model/liveMonitoring.constants'
import { FaultPanel, type FaultPanelProps } from './FaultPanel'
import type { InactiveDevicesTabProps } from './InactiveDevicesTab'

const NOW = Date.now()
const data = buildLiveMonitoringMock(NOW)
const ALL_LAYERS: FaultFilters = { ...DEFAULT_FILTERS, layers: ['FUSES', 'TRANSFORMERS'] }

function renderPanel(overrides: Partial<FaultPanelProps> = {}) {
  const props: FaultPanelProps = {
    tab: 'ACTIVE',
    onTabChange: vi.fn(),
    activeFaults: selectFaults(data.faults, ALL_LAYERS, 'OPEN', NOW),
    resolved: {
      faults: selectFaults(data.faults, ALL_LAYERS, 'RESOLVED', NOW),
      isLoading: false,
      isError: false,
      onRetry: vi.fn(),
    },
    counters: data.counters,
    filters: DEFAULT_FILTERS,
    onFiltersChange: vi.fn(),
    isLoading: false,
    isError: false,
    onRetry: vi.fn(),
    ...overrides,
  }
  render(
    <MemoryRouter>
      <FaultPanel {...props} />
    </MemoryRouter>
  )
  return props
}

describe('FaultPanel', () => {
  it('shows the header, counters and the active faults sorted like the Figma panel', () => {
    // Arrange & Act
    renderPanel()

    // Assert
    const panel = screen.getByRole('complementary', { name: 'Gestión de fallas' })
    expect(within(panel).getByText('7 activas')).toBeInTheDocument()
    const counters = within(panel).getByRole('region', { name: 'Resumen de nodos con alarma' })
    expect(within(counters).getByText('7')).toBeInTheDocument()
    const cards = within(panel).getAllByRole('article')
    expect(cards[0]).toHaveAccessibleName('Apertura de fusible · ND04821A07 · Ramal B')
    expect(within(panel).getByRole('link', { name: /Alarmas anteriores/ })).toHaveAttribute(
      'href',
      '/analysis'
    )
  })

  it('widens the panel with the keyboard from its resize handle', async () => {
    renderPanel()
    const handle = screen.getByRole('separator', { name: 'Ajustar el ancho del panel de fallas' })
    const panel = screen.getByRole('complementary', { name: 'Gestión de fallas' })

    expect(handle).toHaveAttribute('aria-valuenow', '360')
    handle.focus()
    await userEvent.keyboard('{ArrowLeft}')

    expect(handle).toHaveAttribute('aria-valuenow', '384')
    expect(panel.style.getPropertyValue('--fault-panel-width')).toBe('384px')
  })

  it('requests a tab change and shows the resolved list', async () => {
    const props = renderPanel()
    await userEvent.click(screen.getByRole('tab', { name: 'Resueltas' }))
    expect(props.onTabChange).toHaveBeenCalledWith('RESOLVED')
  })

  it('renders the resolved faults on the resolved tab', () => {
    renderPanel({ tab: 'RESOLVED' })

    expect(screen.getByRole('heading', { name: 'Fallas resueltas' })).toBeInTheDocument()
    expect(screen.getAllByRole('article')).toHaveLength(2)
  })

  it('shows the placeholder on the inactive devices tab while there is no data', () => {
    renderPanel({ tab: 'INACTIVE' })

    expect(screen.getByText(/dispositivos inactivos llegará/)).toBeInTheDocument()
    expect(screen.queryByRole('article')).not.toBeInTheDocument()
  })

  describe('inactive devices tab', () => {
    const everywhere = { zone: ALL, substation: ALL, circuit: ALL }
    const views = selectInactiveDevices(buildInactiveDevicesSnapshot(NOW), everywhere)

    function renderInactive(overrides: Partial<InactiveDevicesTabProps> = {}) {
      const inactive: InactiveDevicesTabProps = {
        devices: views,
        timeWindow: 'LAST_DAY',
        onTimeWindowChange: vi.fn(),
        isLoading: false,
        isError: false,
        onRetry: vi.fn(),
        ...overrides,
      }
      renderPanel({ tab: 'INACTIVE', inactive })
      return inactive
    }

    it('lists the devices in the backend order (F-40) and counts those silent now', () => {
      renderInactive()

      const cards = screen.getAllByRole('article')
      expect(cards.map((card) => card.getAttribute('aria-label'))).toEqual([
        'ND04410C07 · Inactivo ahora',
        'ND08890C04 · Inactivo ahora',
        'ND06420A08 · Inactivo ahora',
        'ND07120D05 · Inactivo en el periodo',
        'ND02218B09 · Inactivo en el periodo',
      ])
      expect(screen.getByText('3 inactivos ahora')).toBeInTheDocument()
      expect(
        screen.getByText('5 dispositivos · último día · mayor silencio primero')
      ).toBeInTheDocument()
      expect(screen.getByRole('link', { name: /Alarmas anteriores/ })).toHaveAttribute(
        'href',
        '/analysis'
      )
    })

    it('reports the time window', async () => {
      const inactive = renderInactive()

      await userEvent.click(screen.getByRole('button', { name: 'Última hora' }))

      expect(inactive.onTimeWindowChange).toHaveBeenCalledWith('LAST_HOUR')
    })

    it('offers no location filter of its own: it follows the map filter (F-41)', () => {
      renderInactive()

      expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
    })

    it('shows the empty state when no device is inactive', () => {
      renderInactive({ devices: [] })

      expect(screen.getByText('No hay dispositivos inactivos en este periodo.')).toBeInTheDocument()
      expect(screen.getByText('0 inactivos ahora')).toBeInTheDocument()
    })

    it('shows skeletons while loading', () => {
      renderInactive({ isLoading: true, devices: [] })

      expect(screen.getByLabelText('Cargando dispositivos inactivos')).toHaveAttribute(
        'aria-busy',
        'true'
      )
    })

    it('shows the error state with a retry action', async () => {
      const inactive = renderInactive({ isError: true })

      expect(screen.getByRole('alert')).toHaveTextContent(
        'No se pudieron cargar los dispositivos inactivos.'
      )
      await userEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
      expect(inactive.onRetry).toHaveBeenCalledTimes(1)
    })
  })

  it('shows the resolved alarms with their own count and note, and no node counters (US16)', () => {
    renderPanel({ tab: 'RESOLVED' })

    const panel = screen.getByRole('complementary', { name: 'Gestión de fallas' })
    expect(within(panel).getByText('2 resueltas')).toBeInTheDocument()
    expect(within(panel).getByRole('heading', { name: 'Fallas resueltas' })).toBeInTheDocument()
    expect(
      within(panel).getByText('Resueltas automáticamente por el equipo · la más reciente primero')
    ).toBeInTheDocument()
    expect(within(panel).getAllByRole('article')).toHaveLength(2)
    expect(
      within(panel).queryByRole('region', { name: 'Resumen de nodos con alarma' })
    ).not.toBeInTheDocument()
  })

  it('shows the loading state of the resolved list, whatever the active list is doing', () => {
    renderPanel({
      tab: 'RESOLVED',
      isError: true,
      resolved: { faults: [], isLoading: true, isError: false, onRetry: vi.fn() },
    })

    expect(screen.getByLabelText('Cargando fallas')).toHaveAttribute('aria-busy', 'true')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('shows the error of the resolved list with a retry', async () => {
    const onRetry = vi.fn()
    renderPanel({
      tab: 'RESOLVED',
      resolved: { faults: [], isLoading: false, isError: true, onRetry },
    })

    const alert = screen.getByRole('alert')
    await userEvent.click(within(alert).getByRole('button', { name: 'Reintentar' }))
    expect(onRetry).toHaveBeenCalledOnce()
  })

  it('says so when no alarm was resolved in the window', () => {
    renderPanel({
      tab: 'RESOLVED',
      resolved: { faults: [], isLoading: false, isError: false, onRetry: vi.fn() },
    })

    expect(screen.getByText('No hay fallas que coincidan con los filtros.')).toBeInTheDocument()
    expect(screen.getByText('0 resueltas')).toBeInTheDocument()
  })

  it('reports a change of the last hour / last day selector', async () => {
    const props = renderPanel()

    await userEvent.click(screen.getByRole('button', { name: 'Última hora' }))

    expect(props.onFiltersChange).toHaveBeenCalledWith({ timeWindow: 'LAST_HOUR' })
  })

  it('has no filter of its own apart from its tabs and the last hour / last day selector (F-56)', () => {
    // Arrange & Act
    renderPanel()

    // Assert: it follows the filter at the top of the map, so it offers no select or switch
    const panel = screen.getByRole('complementary', { name: 'Gestión de fallas' })
    expect(within(panel).queryAllByRole('combobox')).toHaveLength(0)
    expect(within(panel).queryAllByRole('switch')).toHaveLength(0)
    expect(within(panel).getAllByRole('tab')).toHaveLength(3)
    expect(within(panel).getByRole('group', { name: 'Mostrar' })).toBeInTheDocument()
  })

  it('shows skeletons while loading and hides the counters without data', () => {
    renderPanel({ isLoading: true, counters: null })

    expect(screen.getByLabelText('Cargando fallas')).toHaveAttribute('aria-busy', 'true')
    expect(
      screen.queryByRole('region', { name: 'Resumen de nodos con alarma' })
    ).not.toBeInTheDocument()
  })

  it('shows the error state with a retry action', async () => {
    const props = renderPanel({ isError: true })

    expect(screen.getByRole('alert')).toHaveTextContent('No se pudieron cargar las fallas.')
    await userEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
    expect(props.onRetry).toHaveBeenCalledTimes(1)
  })

  it('uses the singular for a single active fault', () => {
    renderPanel({ activeFaults: selectFaults(data.faults, ALL_LAYERS, 'OPEN', NOW).slice(0, 1) })

    expect(screen.getByText('1 activa')).toBeInTheDocument()
  })

  it('shows the empty state when no fault matches', () => {
    renderPanel({ activeFaults: [] })

    expect(screen.getByText('No hay fallas que coincidan con los filtros.')).toBeInTheDocument()
    expect(screen.getByText('0 activas')).toBeInTheDocument()
  })

  it('renders the mobile sheet as a closable dialog', async () => {
    const onClose = vi.fn()
    renderPanel({
      closeLabel: 'Cerrar panel de fallas',
      isMobileOpen: true,
      onClose,
    })

    const panel = screen.getByRole('dialog', { name: 'Gestión de fallas' })
    expect(panel).toHaveAttribute('aria-modal', 'true')
    expect(document.activeElement).toBe(
      within(panel).getByRole('button', { name: 'Cerrar panel de fallas' })
    )
    await userEvent.click(within(panel).getByRole('button', { name: 'Cerrar panel de fallas' }))
    expect(onClose).toHaveBeenCalledOnce()
    await userEvent.keyboard('{Escape}')
    expect(onClose).toHaveBeenCalledTimes(2)
  })
})
