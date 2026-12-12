/**
 * NodeAlarmHistory — Alarm history tab of the node view (F-43, F-74): the accumulated communication
 * inactivity of the node and of each device, then its past and open faults and alarms. Seeing both
 * side by side tells a device problem (silences, no faults) from a network one (faults, devices reporting).
 */
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Badge, Button, Icon, Skeleton, ToggleChip, type BadgeTone } from '@/design-system/atoms'
import { ApiError } from '@/services/http/httpClient'
import { formatDateTime, formatDuration } from '@/utils/formatDateTime'
import { useNodeAlarmsQuery } from '../../hooks/useNodeAlarmsQuery'
import type { PhaseClassification } from '../../model/liveMonitoring.types'
import { deviceInactivityMinutes, nodeInactivityMinutes } from '../../model/nodeAlarms.rules'
import type { NodeAlarmHistory, NodeAlarmRecord } from '../../model/nodeAlarms.types'
import { TIME_WINDOWS, type TimeWindow } from '../../model/nodeTelemetry.types'

export interface NodeAlarmHistoryProps {
  nodeId: string
}

/** The mockup opens on the last 30 days. */
const DEFAULT_WINDOW: TimeWindow = '30d'
const SKELETON_ROWS = 4

const CLASSIFICATION_TONE: Record<PhaseClassification, BadgeTone> = {
  MONOPHASIC: 'info',
  BIPHASIC: 'warning',
  TRIPHASIC: 'danger',
}

export function NodeAlarmHistory({ nodeId }: NodeAlarmHistoryProps) {
  const { t } = useTranslation('dashboard')
  const [window, setWindow] = useState<TimeWindow>(DEFAULT_WINDOW)
  const query = useNodeAlarmsQuery(nodeId, window)
  const isNotFound = query.error instanceof ApiError && query.error.isNotFound()

  return (
    <div className="flex flex-col gap-3">
      <div role="group" aria-label={t('nodeView.window.label')} className="flex flex-wrap gap-2">
        {TIME_WINDOWS.map((value) => (
          <ToggleChip
            key={value}
            label={t(`nodeView.window.${value}`)}
            isActive={window === value}
            onClick={() => setWindow(value)}
          />
        ))}
      </div>

      {query.isPending && (
        <div role="status" aria-label={t('nodeAlarms.loading')} className="flex flex-col gap-2">
          {Array.from({ length: SKELETON_ROWS }, (_, row) => (
            <Skeleton key={row} shape="rect" className="h-14 w-full" />
          ))}
        </div>
      )}

      {query.isError && (
        <div role="alert" className="flex flex-col items-start gap-2 text-sm text-text-primary">
          <p>{t(isNotFound ? 'nodeView.notFound' : 'nodeAlarms.error')}</p>
          {!isNotFound && (
            <Button
              label={t('nodeDetail.retry')}
              variant="outline"
              onClick={() => void query.refetch()}
            />
          )}
        </div>
      )}

      {query.data && <AlarmHistoryBody history={query.data} window={window} />}
    </div>
  )
}

function AlarmHistoryBody({ history, window }: { history: NodeAlarmHistory; window: TimeWindow }) {
  const { t, i18n } = useTranslation('dashboard')
  const range = { from: history.from, to: history.to }
  const total = nodeInactivityMinutes(history.devices, range)

  return (
    <>
      <section
        aria-label={t('nodeAlarms.inactivity.title')}
        className="flex flex-col gap-2 rounded-lg border border-feedback-warning-text/20 bg-feedback-warning-bg p-3 text-feedback-warning-text"
      >
        <div className="flex items-center gap-3">
          <Icon name="clock" size="md" className="shrink-0" />
          <div className="min-w-0">
            <h3 className="text-xs font-medium">{t('nodeAlarms.inactivity.title')}</h3>
            <p className="text-lg font-bold">
              {t('nodeAlarms.inactivity.total', {
                duration: formatDuration(total, i18n.language),
                period: t(`nodeAlarms.period.${window}`),
              })}
            </p>
          </div>
        </div>
        {history.devices.length > 0 && (
          <ul
            aria-label={t('nodeAlarms.inactivity.perDevice')}
            className="flex flex-col gap-0.5 text-xs"
          >
            {history.devices.map((device) => (
              <li key={device.deviceId} className="flex justify-between gap-2">
                <span className="truncate">
                  {t(`nodeAlarms.kind.${device.kind}`)} {device.deviceId} · {device.sourceId}
                </span>
                <span className="font-semibold whitespace-nowrap">
                  {formatDuration(deviceInactivityMinutes(device, range), i18n.language)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="node-alarms-list" className="flex flex-col gap-2">
        <h3 id="node-alarms-list" className="text-sm font-semibold text-text-heading">
          {t('nodeAlarms.list')}
        </h3>
        {history.alarms.length === 0 ? (
          <p className="text-sm text-text-secondary">{t('nodeAlarms.empty')}</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {history.alarms.map((alarm) => (
              <AlarmRow key={alarm.id} alarm={alarm} />
            ))}
          </ul>
        )}
      </section>
    </>
  )
}

function AlarmRow({ alarm }: { alarm: NodeAlarmRecord }) {
  const { t, i18n } = useTranslation('dashboard')
  const isOpen = alarm.end === null
  const duration = formatDuration(alarm.durationMinutes, i18n.language)

  return (
    <li className="flex items-center justify-between gap-3 rounded-lg border border-border-default bg-bg-surface-alt p-3">
      <div className="min-w-0">
        <p className="text-sm font-semibold text-text-heading">
          {formatDateTime(alarm.start, i18n.language)}
        </p>
        <p className="text-xs text-text-secondary">
          {isOpen
            ? t('nodeAlarms.durationOpen', { duration })
            : t('nodeAlarms.duration', {
                duration,
                end: formatDateTime(alarm.end as Date, i18n.language, 'short'),
              })}
        </p>
        <p className="truncate text-xs text-text-muted">
          {t(`alertType.${alarm.type}`)} · {alarm.sourceId}
          {alarm.channel && ` · ${t('nodeAlarms.channel', { channel: alarm.channel })}`}
        </p>
      </div>
      <div className="flex shrink-0 flex-wrap justify-end gap-1.5">
        {alarm.classification && (
          <Badge
            label={t(`classification.${alarm.classification}`)}
            tone={CLASSIFICATION_TONE[alarm.classification]}
          />
        )}
        <Badge
          label={t(`status.${isOpen ? 'OPEN' : 'RESOLVED'}`)}
          tone={isOpen ? 'danger' : 'success'}
        />
      </div>
    </li>
  )
}
