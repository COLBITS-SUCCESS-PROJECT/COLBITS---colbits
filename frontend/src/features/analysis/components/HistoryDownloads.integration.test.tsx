/** Download actions using the real HTTP adapter and simulated report responses. */
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import '@/i18n'
import { ENV } from '@/config/env'
import { EMPTY_SCOPE } from '../model/history.constants'
import { HistoryDownloads } from './HistoryDownloads'

const range = { from: '2026-12-01', to: '2026-12-03' }
const scope = { ...EMPTY_SCOPE, zone: '2', circuit: '17' }
const reportPaths = { ...ENV.HISTORY_REPORT_PATHS }

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  Object.assign(ENV.HISTORY_REPORT_PATHS, reportPaths)
})

describe('HistoryDownloads', () => {
  it.each([
    [
      'xlsx',
      '/faults/indicators/xlsx',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    ],
    ['csv', '/faults/indicators/csv', 'text/csv; charset=utf-8'],
    ['pdf', '/faults/indicators/pdf', 'application/pdf'],
  ] as const)('downloads %s using the active filters', async (format, endpoint, mime) => {
    const fetch = vi.fn(
      async (_input: RequestInfo | URL) =>
        new Response(format === 'pdf' ? '%PDF-1.7' : 'simulated bytes', {
          headers: { 'Content-Type': mime },
        })
    )
    vi.stubGlobal('fetch', fetch)
    const createObjectURL = vi.fn(() => 'blob:report')
    vi.stubGlobal(
      'URL',
      Object.assign(class extends URL {}, { createObjectURL, revokeObjectURL: vi.fn() })
    )
    let downloaded = ''
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement
    ) {
      downloaded = this.download
    })
    render(<HistoryDownloads range={range} scope={scope} minDurationFilter />)
    await userEvent.click(screen.getByRole('button', { name: format.toUpperCase() }))
    await waitFor(() => expect(downloaded).toBe(`colbits-2026-12-01-2026-12-03.${format}`))
    const path = String(fetch.mock.calls[0]?.[0])
    expect(path.split('?')[0]).toBe(`${ENV.API_BASE_URL}${endpoint}`)
    const params = new URLSearchParams(path.split('?')[1])
    expect(params.get('circuit_id')).toBe('17')
    expect(params.has('zone_id')).toBe(false)
    expect(params.get('from')).toBe('2026-12-01T00:00:00-05:00')
    expect(params.get('to')).toBe('2026-12-03T23:59:59.999-05:00')
    expect(params.get('min_duration_filter')).toBe('true')
  })

  it('confirms a report card download and offers the same file again', async () => {
    Object.assign(ENV.HISTORY_REPORT_PATHS, { csv: '/simulated/export' })
    const fetch = vi.fn(
      async () => new Response('node,count', { headers: { 'Content-Type': 'text/csv' } })
    )
    vi.stubGlobal('fetch', fetch)
    vi.stubGlobal(
      'URL',
      Object.assign(class extends URL {}, {
        createObjectURL: () => 'blob:receipt',
        revokeObjectURL: vi.fn(),
      })
    )
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    render(<HistoryDownloads cards range={range} scope={scope} minDurationFilter />)
    await userEvent.click(screen.getByRole('button', { name: 'Descargar CSV' }))
    expect(await screen.findByRole('dialog', { name: 'Reporte generado' })).toBeVisible()
    const link = screen.getByRole('link', { name: 'Descargar de nuevo' })
    expect(link).toHaveAttribute('download', 'colbits-2026-12-01-2026-12-03.csv')
    expect(link).toHaveAttribute('href', 'blob:receipt')
    expect(fetch).toHaveBeenCalledTimes(1)
    await userEvent.click(screen.getByRole('button', { name: 'Listo' }))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('shows a retryable error for an unexpected JSON response', async () => {
    Object.assign(ENV.HISTORY_REPORT_PATHS, { pdf: '/simulated/export' })
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ error: 'not a file' }))
    )
    render(<HistoryDownloads range={range} scope={scope} minDurationFilter={false} />)
    await userEvent.click(screen.getByRole('button', { name: 'PDF' }))
    expect(await screen.findByRole('alert')).toBeVisible()
    expect(screen.getByRole('button', { name: 'PDF' })).toBeEnabled()
  })

  it('disables downloads when the range is invalid or the endpoint is missing', () => {
    Object.assign(ENV.HISTORY_REPORT_PATHS, { pdf: undefined })
    render(<HistoryDownloads range={null} scope={scope} minDurationFilter={false} />)
    expect(screen.getByRole('button', { name: 'CSV' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'PDF' })).toBeDisabled()
  })

  it('opens a PDF preview for the selection and removes it when filters change', async () => {
    Object.assign(ENV.HISTORY_REPORT_PATHS, { pdf: '/simulated/export' })
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response('%PDF-1.7', {
            headers: { 'Content-Type': 'application/pdf' },
          })
      )
    )
    const revokeObjectURL = vi.fn()
    vi.stubGlobal(
      'URL',
      Object.assign(class extends URL {}, {
        createObjectURL: vi.fn(() => 'blob:preview'),
        revokeObjectURL,
      })
    )
    const { rerender } = render(<HistoryDownloads range={range} scope={scope} minDurationFilter />)
    await userEvent.click(screen.getByRole('button', { name: 'Preparar vista previa del PDF' }))
    const preview = await screen.findByRole('link', { name: 'Abrir vista previa en otra pestaña' })
    expect(preview).toHaveAttribute('href', 'blob:preview')
    expect(preview).toHaveAttribute('target', '_blank')
    rerender(<HistoryDownloads range={range} scope={scope} minDurationFilter={false} />)
    expect(preview).not.toBeInTheDocument()
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:preview')
  })

  it('hands the PDF preview to the device viewer when the browser cannot show it inline', async () => {
    Object.assign(ENV.HISTORY_REPORT_PATHS, { pdf: '/simulated/export' })
    // Chrome on Android has no built-in PDF viewer.
    Object.defineProperty(navigator, 'pdfViewerEnabled', { value: false, configurable: true })
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () => new Response('%PDF-1.7', { headers: { 'Content-Type': 'application/pdf' } })
      )
    )
    vi.stubGlobal(
      'URL',
      Object.assign(class extends URL {}, {
        createObjectURL: vi.fn(() => 'blob:preview'),
        revokeObjectURL: vi.fn(),
      })
    )
    try {
      const { unmount } = render(
        <HistoryDownloads cards range={range} scope={scope} minDurationFilter />
      )
      await userEvent.click(screen.getByRole('button', { name: 'Preparar vista previa del PDF' }))
      const open = await screen.findByRole('link', { name: 'Abrir vista previa del PDF' })
      expect(open).toHaveAttribute('href', 'blob:preview')
      expect(open).toHaveAttribute('download', 'colbits-2026-12-01-2026-12-03.pdf')
      expect(document.querySelector('iframe')).toBeNull()
      unmount()
    } finally {
      Reflect.deleteProperty(navigator, 'pdfViewerEnabled')
    }
  })

  it('rejects content mislabeled as PDF and allows a retry', async () => {
    Object.assign(ENV.HISTORY_REPORT_PATHS, { pdf: '/simulated/export' })
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response('<html>error</html>', {
            headers: { 'Content-Type': 'application/pdf' },
          })
      )
    )
    render(<HistoryDownloads range={range} scope={scope} minDurationFilter />)
    const prepare = screen.getByRole('button', { name: 'Preparar vista previa del PDF' })
    await userEvent.click(prepare)
    expect(await screen.findByRole('alert')).toBeVisible()
    expect(prepare).toBeEnabled()
    expect(screen.queryByRole('link', { name: 'Abrir vista previa en otra pestaña' })).toBeNull()
  })
})
