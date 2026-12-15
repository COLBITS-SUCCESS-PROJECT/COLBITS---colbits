/** Report actions for the currently selected history filters (SCRUM-328, SCRUM-330). */
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Icon } from '@/design-system/atoms'
import { cn } from '@/utils/cn'
import { downloadReport, reportFormats, reportPath, type ReportFormat } from '../api/reports.api'
import type { DateRange, ScopeFilter } from '../model/history.types'
import { HistoryPdfPreview } from './HistoryPdfPreview'
import { ReportReceipt, type ReportFile } from './ReportReceipt'

interface HistoryDownloadsProps {
  cards?: boolean
  range: DateRange | null
  scope: ScopeFilter
  minDurationFilter: boolean
}

const REVOKE_DELAY_MS = 1000

export function HistoryDownloads({
  range,
  scope,
  minDurationFilter,
  cards = false,
}: HistoryDownloadsProps) {
  const { t } = useTranslation('analysis')
  const [file, setFile] = useState<ReportFile | null>(null)
  const inFlight = useRef<AbortController | null>(null)
  useEffect(() => () => inFlight.current?.abort(), [])
  const [pending, setPending] = useState<ReportFormat | null>(null)
  const [failed, setFailed] = useState(false)

  const download = async (format: ReportFormat) => {
    if (!range || !reportPath(format) || inFlight.current) return
    const controller = new AbortController()
    inFlight.current = controller
    setPending(format)
    setFailed(false)
    try {
      const blob = await downloadReport(format, range, scope, minDurationFilter, controller.signal)
      if (controller.signal.aborted) return
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `colbits-${range.from}-${range.to}.${format}`
      document.body.append(link)
      try {
        link.click()
        if (cards) setFile({ name: link.download, blob })
      } finally {
        link.remove()
        window.setTimeout(URL.revokeObjectURL.bind(URL), REVOKE_DELAY_MS, url)
      }
    } catch {
      if (!controller.signal.aborted) setFailed(true)
    } finally {
      inFlight.current = null
      if (!controller.signal.aborted) setPending(null)
    }
  }

  return (
    <section aria-label={t('downloads.title')} className="flex flex-col gap-2">
      {cards && (
        <h2 className="text-lg font-semibold text-text-heading">{t('reportView.formats')}</h2>
      )}
      <div className={cards ? 'grid gap-4 md:grid-cols-3' : 'flex flex-wrap items-center gap-2'}>
        {!cards && <span className="text-sm font-semibold">{t('downloads.title')}</span>}
        {reportFormats.map((format) => {
          const name = t('downloads.formats.' + format)
          const action = (
            <Button
              key={format}
              variant={cards && format === 'pdf' ? 'primary' : 'outline'}
              iconLeft="download"
              isLoading={pending === format}
              disabled={!range || !reportPath(format) || pending !== null}
              className={cn(cards && 'col-span-2 w-full md:w-auto')}
              onClick={() => void download(format)}
              label={
                pending === format
                  ? t('downloads.pending', { format: name })
                  : cards
                    ? t('reportView.download', { format: name })
                    : name
              }
            />
          )
          if (!cards) return action
          return (
            <article
              key={format}
              // Phones: a compact row (icon beside the name) instead of a tall card.
              className="grid min-w-0 grid-cols-[auto_1fr] items-center gap-x-3 gap-y-2 rounded-xl border border-border-default bg-bg-surface p-4 md:flex md:flex-col md:items-start md:gap-3 md:p-5"
            >
              <span
                className={cn(
                  'row-span-2 rounded-lg p-2.5 md:p-3',
                  format === 'pdf'
                    ? 'bg-feedback-danger-bg text-action-primary'
                    : 'bg-bg-surface-alt text-action-link'
                )}
              >
                <Icon name="file" size="xl" />
              </span>
              <h3 className="font-bold text-text-heading">{name}</h3>
              <p className="text-sm text-text-secondary md:mb-auto">
                {t('reportView.description.' + format)}
              </p>
              {action}
            </article>
          )
        })}
      </div>
      {file && <ReportReceipt file={file} onClose={() => setFile(null)} />}
      {range && reportPath('pdf') && (
        <HistoryPdfPreview
          key={JSON.stringify([range, scope, minDurationFilter])}
          range={range}
          scope={scope}
          minDurationFilter={minDurationFilter}
          embedded={cards}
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
