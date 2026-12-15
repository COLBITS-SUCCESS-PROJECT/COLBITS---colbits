/**
 * One answer of the assistant (FE-C05, FE-C06, FE-C08): the Spanish text as sent, the table, a small
 * note with what was queried, the Excel download and the suggested questions. Nothing is computed here
 * (FE-C10).
 */
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/design-system/atoms'
import { downloadChatFile } from '../api/chat.api'
import type { ChatAnswerDto, ChatDownloadDto } from '../api/chat.dto'

/** `**x**` → <strong>x</strong>; everything else is plain text (never HTML). */
export function EmphasizedText({ text }: Readonly<{ text: string }>) {
  const parts = text.split(/\*\*(.+?)\*\*/g)
  return (
    <p>
      {parts.map((part, index) =>
        index % 2 === 1 ? (
          <strong key={index} className="font-semibold">
            {part}
          </strong>
        ) : (
          part
        )
      )}
    </p>
  )
}

function DownloadButton({ download }: Readonly<{ download: ChatDownloadDto }>) {
  const { t } = useTranslation('chatbot')
  const [pending, setPending] = useState(false)
  const [failed, setFailed] = useState(false)

  const save = async () => {
    setPending(true)
    setFailed(false)
    try {
      await downloadChatFile(download)
    } catch {
      setFailed(true)
    } finally {
      setPending(false)
    }
  }

  return (
    <div className="mt-3">
      <Button
        label={t('download')}
        variant="outline"
        iconLeft="download"
        isLoading={pending}
        onClick={() => void save()}
      />
      {failed && (
        <p role="alert" className="mt-1 text-xs text-feedback-danger-text">
          {t('downloadError')}
        </p>
      )}
    </div>
  )
}

interface ChatAnswerProps {
  answer: ChatAnswerDto
}

export function ChatAnswer({ answer }: Readonly<ChatAnswerProps>) {
  const note = [answer.scope_label, answer.range?.label].filter(Boolean).join(' · ')

  return (
    <>
      <EmphasizedText text={answer.text} />
      {answer.table && (
        <div className="mt-3 max-h-56 overflow-auto rounded-lg border border-border-default">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="sticky top-0 bg-bg-surface-alt">
              <tr>
                {answer.table.columns.map((column) => (
                  <th
                    key={column}
                    scope="col"
                    className="px-2 py-1.5 font-semibold whitespace-nowrap"
                  >
                    {column}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {answer.table.rows.map((row, rowIndex) => (
                <tr key={rowIndex} className="border-t border-border-default">
                  {row.map((cell, cellIndex) => (
                    <td key={cellIndex} className="px-2 py-1 whitespace-nowrap">
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {note && <p className="mt-2 text-xs text-text-secondary">{note}</p>}
      {answer.download && <DownloadButton download={answer.download} />}
    </>
  )
}
