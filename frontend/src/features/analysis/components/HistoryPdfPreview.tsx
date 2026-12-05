/** Preview the PDF associated with one historical selection (SCRUM-330). */
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/design-system/atoms'
import { downloadReport } from '../api/reports.api'
import type { DateRange, ScopeFilter } from '../model/history.types'

interface HistoryPdfPreviewProps {
  range: DateRange
  scope: ScopeFilter
  minDurationFilter: boolean
  embedded?: boolean
  disabled: boolean
}

export function HistoryPdfPreview({
  range,
  scope,
  minDurationFilter,
  embedded,
  disabled,
}: HistoryPdfPreviewProps) {
  const { t } = useTranslation('analysis')
  const request = useRef<AbortController | null>(null)
  const [pending, setPending] = useState(false)
  const [failed, setFailed] = useState(false)
  const [url, setUrl] = useState<string>()

  useEffect(() => () => request.current?.abort(), [])
  useEffect(
    () => () => {
      if (url) URL.revokeObjectURL(url)
    },
    [url]
  )

  const prepare = async () => {
    if (request.current) return
    const controller = new AbortController()
    request.current = controller
    setPending(true)
    setFailed(false)
    setUrl(undefined)
    try {
      const pdf = await downloadReport('pdf', range, scope, minDurationFilter, controller.signal)
      // A mislabeled JSON or HTML response must never open as a preview.
      if ((await pdf.slice(0, 5).text()) !== '%PDF-') throw new Error('Invalid PDF signature')
      if (!controller.signal.aborted) setUrl(URL.createObjectURL(pdf))
    } catch {
      if (!controller.signal.aborted) setFailed(true)
    } finally {
      request.current = null
      if (!controller.signal.aborted) setPending(false)
    }
  }

  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <Button
          label={t('downloads.preparePreview')}
          variant="ghost"
          disabled={disabled}
          isLoading={pending}
          onClick={() => void prepare()}
        />
        {url && (
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 items-center rounded px-2 text-sm font-semibold text-action-link underline focus-visible:outline-2 focus-visible:outline-border-focus"
          >
            {t('downloads.openPreview')}
          </a>
        )}
      </div>
      {embedded && url && (
        <iframe
          title={t('downloads.preparePreview')}
          src={url}
          className="h-[65vh] w-full rounded-xl border border-border-default"
        />
      )}
      {failed && (
        <p role="alert" className="text-sm text-text-primary">
          {t('downloads.previewError')}
        </p>
      )}
    </>
  )
}
