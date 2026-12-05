/** Accessible confirmation for the downloaded file. Reuse the same bytes on repeat download. */
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Icon } from '@/design-system/atoms'

export interface ReportFile {
  name: string
  blob: Blob
}

interface ReceiptProps {
  file: ReportFile
  onClose: () => void
}

export function ReportReceipt({ file, onClose }: ReceiptProps) {
  const { t, i18n } = useTranslation('analysis')
  const dialog = useRef<HTMLDialogElement>(null)
  const [href, setHref] = useState('')
  useEffect(() => {
    const url = URL.createObjectURL(file.blob)
    setHref(url)
    const element = dialog.current
    element?.showModal()
    return () => {
      element?.close()
      URL.revokeObjectURL(url)
    }
  }, [file])
  return (
    <dialog
      ref={dialog}
      aria-labelledby="report-ready"
      onCancel={onClose}
      className="m-auto w-full max-w-md rounded-2xl bg-bg-surface p-6 text-text-primary shadow-card backdrop:bg-bg-overlay"
    >
      <Icon name="check" size="xl" />
      <h2 id="report-ready" className="mt-2 text-lg font-bold">
        {t('reportView.ready')}
      </h2>
      <p className="my-4 break-all rounded-lg bg-bg-surface-alt p-3">
        {file.name}
        <br />
        <small>
          {new Intl.NumberFormat(i18n.language, { style: 'unit', unit: 'byte' }).format(
            file.blob.size
          )}
        </small>
      </p>
      <div className="flex flex-wrap items-center justify-end gap-4">
        <a
          href={href}
          download={file.name}
          className="inline-flex min-h-11 items-center font-semibold text-action-link underline"
        >
          {t('reportView.again')}
        </a>
        <Button label={t('reportView.done')} onClick={onClose} />
      </div>
    </dialog>
  )
}
