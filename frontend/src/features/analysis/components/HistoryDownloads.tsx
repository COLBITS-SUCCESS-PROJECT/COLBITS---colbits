/** Report actions for the currently selected history filters (SCRUM-328, SCRUM-330). */
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/design-system/atoms'
import { downloadReport, reportFormats, reportPath, type ReportFormat } from '../api/reports.api'
import type { DateRange, ScopeFilter } from '../model/history.types'
import { HistoryPdfPreview } from './HistoryPdfPreview'

interface HistoryDownloadsProps {
  range: DateRange | null
  scope: ScopeFilter
  minDurationFilter: boolean
}

const REVOKE_DELAY_MS = 1000

export function HistoryDownloads({ range, scope, minDurationFilter }: HistoryDownloadsProps) {
  const { t } = useTranslation('analysis')
  const inFlight = useRef(false)
  const [pending, setPending] = useState<ReportFormat | null>(null)
  const [failed, setFailed] = useState(false)

  const download = async (format: ReportFormat) => {
    if (!range || !reportPath(format) || inFlight.current) return
    inFlight.current = true
    setPending(format)
    setFailed(false)
    try {
      const blob = await downloadReport(format, range, scope, minDurationFilter)
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `colbits-${range.from}-${range.to}.${format}`
      document.body.append(link)
      try {
        link.click()
      } finally {
        link.remove()
        window.setTimeout(() => URL.revokeObjectURL(url), REVOKE_DELAY_MS)
      }
    } catch {
      setFailed(true)
    } finally {
      inFlight.current = false
      setPending(null)
    }
  }

  return (
    <section aria-label={t('downloads.title')} className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-semibold">{t('downloads.title')}</span>
        {reportFormats.map((format) => (
          <Button
            key={format}
            variant="outline"
            iconLeft="download"
            isLoading={pending === format}
            disabled={!range || !reportPath(format) || pending !== null}
            onClick={() => void download(format)}
            label={
              pending === format
                ? t('downloads.pending', { format: format.toUpperCase() })
                : t('downloads.formats.' + format)
            }
          />
        ))}
      </div>
      {range && reportPath('pdf') && (
        <HistoryPdfPreview
          key={JSON.stringify([range, scope, minDurationFilter])}
          range={range}
          scope={scope}
          minDurationFilter={minDurationFilter}
          disabled={pending !== null}
        />
      )}
      {reportFormats.some((format) => !reportPath(format)) && (
        <p className="text-sm text-text-secondary">{t('downloads.unavailable')}</p>
      )}
      {failed && (
        <p role="alert" className="text-sm text-text-primary">
          {t('downloads.error')}
        </p>
      )}
    </section>
  )
}
