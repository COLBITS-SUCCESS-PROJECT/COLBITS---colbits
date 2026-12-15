/** Preview the PDF associated with one historical selection (SCRUM-330). */
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/design-system/atoms'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { downloadReport } from '../api/reports.api'
import type { DateRange, ScopeFilter } from '../model/history.types'

/** Phones and tablets: Safari only paints the first page of a PDF inside an iframe, and it cannot scroll. */
const TOUCH_DEVICE_QUERY = '(max-width: 1023px) and (pointer: coarse)'

/** False on browsers with no built-in PDF viewer, such as Chrome and Firefox on Android. */
const hasPdfViewer = () => typeof navigator === 'undefined' || navigator.pdfViewerEnabled !== false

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
  const isTouchDevice = useMediaQuery(TOUCH_DEVICE_QUERY)
  const [pdfViewer] = useState(hasPdfViewer)
  // Without an inline viewer the PDF goes to the device's own one: a new tab where the browser can
  // show it, otherwise a download that the phone opens in its PDF app.
  const inline = pdfViewer && !isTouchDevice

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
            download={pdfViewer ? undefined : `colbits-${range.from}-${range.to}.pdf`}
            className={
              inline
                ? 'inline-flex min-h-11 items-center rounded px-2 text-sm font-semibold text-action-link underline focus-visible:outline-2 focus-visible:outline-border-focus'
                : 'inline-flex min-h-11 items-center rounded-lg bg-action-primary px-4 text-sm font-semibold text-text-inverse focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-border-focus'
            }
          >
            {t(inline ? 'downloads.openPreview' : 'downloads.openPreviewDevice')}
          </a>
        )}
      </div>
      {url && !inline && (
        <p className="text-xs text-text-secondary">{t('downloads.previewDeviceHint')}</p>
      )}
      {embedded && inline && url && (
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
