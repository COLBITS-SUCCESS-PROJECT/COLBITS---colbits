/** Downloads scoped historical reports as binary files. */
import { ENV } from '@/config/env'
import { httpClient } from '@/services/http/httpClient'
import type { DateRange, ScopeFilter } from '../model/history.types'
import { indicatorsQueryString } from './indicators.api'

export const reportFormats = ['xlsx', 'csv', 'pdf'] as const
export type ReportFormat = (typeof reportFormats)[number]

const contentTypes: Record<ReportFormat, string> = {
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  csv: 'text/csv',
  pdf: 'application/pdf',
}

export function reportPath(format: ReportFormat): string | undefined {
  const path = ENV.HISTORY_REPORT_PATHS[format]
  return path && /^\/[a-zA-Z0-9_/-]+$/.test(path) ? path : undefined
}

export async function downloadReport(
  format: ReportFormat,
  range: DateRange,
  scope: ScopeFilter,
  minDurationFilter: boolean,
  signal?: AbortSignal
): Promise<Blob> {
  const path = reportPath(format)
  if (!path) throw new Error('Report endpoint is unavailable')
  const query = indicatorsQueryString(range, scope, minDurationFilter)
  const blob = await httpClient<Blob>(`${path}?${query}`, { responseType: 'blob', signal })
  if (!blob?.size || blob.type.split(';')[0] !== contentTypes[format]) {
    throw new Error('Invalid report response')
  }
  if (format === 'pdf' && (await blob.slice(0, 5).text()) !== '%PDF-') {
    throw new Error('Invalid PDF signature')
  }
  return blob
}
