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
    ['pdf', '/simulated/export', 'application/pdf'],
  ] as const)('downloads %s using the active filters', async (format, endpoint, mime) => {
    if (format === 'pdf') Object.assign(ENV.HISTORY_REPORT_PATHS, { pdf: endpoint })
    const fetch = vi.fn(
      async (_input: RequestInfo | URL) =>
        new Response('simulated bytes', { headers: { 'Content-Type': mime } })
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
})
