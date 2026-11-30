/** NodeTimeSeries — Falcon history of one fuse of the node, in the Time series tab of the node panel (F-28, F-72). */
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Skeleton, ToggleChip } from '@/design-system/atoms'
import { ApiError } from '@/services/http/httpClient'
import { formatDateTime } from '@/utils/formatDateTime'
import { useFalconTelemetryQuery } from '../../hooks/useFalconTelemetryQuery'
import { chartRows, hasRecords, replacementsOf } from '../../model/nodeTelemetry.rules'
import {
  DEFAULT_TIME_WINDOW,
  TIME_WINDOWS,
  type FalconMetric,
  type FalconTelemetry,
  type FuseSeries,
  type TimeWindow,
} from '../../model/nodeTelemetry.types'
import { TelemetryChart } from '../TelemetryChart/TelemetryChart'

export interface NodeTimeSeriesProps {
  nodeId: string
}

const SKELETON_CHARTS = 4

/** The six Falcon charts of F-72, in the order of the design. */
const CHARTS: Array<{ metric: FalconMetric; unit?: string; color: string }> = [
  { metric: 'state', color: 'var(--color-red-500)' },
  { metric: 'voltage', color: 'var(--color-blue-500)' },
  { metric: 'temperature', unit: '°C', color: 'var(--color-yellow-500)' },
  { metric: 'supercaps', unit: '%', color: 'var(--color-green-500)' },
  { metric: 'solar', unit: 'V', color: 'var(--color-blue-500)' },
  { metric: 'inclination', unit: '°', color: 'var(--color-slate-400)' },
]

interface FuseOption {
  fuse: FuseSeries
  /** Set letter when the node has more than one set, so equal phases can be told apart. */
  branch: string | null
}

/** Falcon currently installed on a fuse: the one of its last record. */
function currentDevice(fuse: FuseSeries): string | null {
  return fuse.points[fuse.points.length - 1]?.deviceId ?? null
}

export function NodeTimeSeries({ nodeId }: NodeTimeSeriesProps) {
  const { t } = useTranslation('dashboard')
  const [window, setWindow] = useState<TimeWindow>(DEFAULT_TIME_WINDOW)
  const telemetry = useFalconTelemetryQuery(nodeId, window)
  const isNotFound = telemetry.error instanceof ApiError && telemetry.error.isNotFound()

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

      {telemetry.isPending && (
        <div role="status" aria-label={t('nodeView.loading')} className="flex flex-col gap-3">
          {Array.from({ length: SKELETON_CHARTS }, (_, index) => (
            <Skeleton key={index} shape="rect" className="h-28 w-full" />
          ))}
        </div>
      )}

      {telemetry.isError && (
        <div role="alert" className="flex flex-col items-start gap-2 text-sm text-text-primary">
          <p>{t(isNotFound ? 'nodeView.notFound' : 'nodeView.error')}</p>
          {!isNotFound && (
            <Button
              label={t('nodeDetail.retry')}
              variant="outline"
              onClick={() => void telemetry.refetch()}
            />
          )}
        </div>
      )}

      {telemetry.data && <FuseCharts telemetry={telemetry.data} />}
    </div>
  )
}

function FuseCharts({ telemetry }: { telemetry: FalconTelemetry }) {
  const { t, i18n } = useTranslation('dashboard')
  const [chosenId, setChosenId] = useState<string | null>(null)
  const multipleSets = telemetry.fuseSets.length > 1
  const options: FuseOption[] = telemetry.fuseSets.flatMap((set) =>
    set.fuses.map((fuse) => ({ fuse, branch: multipleSets ? set.branch : null }))
  )

  if (!hasRecords(options.map((option) => option.fuse))) {
    return <p className="text-sm text-text-secondary">{t('nodeView.empty')}</p>
  }

  // The first fuse with records until the user picks one.
  const selected =
    options.find((option) => option.fuse.id === chosenId) ??
    options.find((option) => option.fuse.points.length > 0) ??
    options[0]
  const fuse = selected.fuse
  const replacements = replacementsOf(fuse)
  const label = (option: FuseOption) =>
    [option.branch, option.fuse.phase, currentDevice(option.fuse)].filter(Boolean).join(' · ')
  const caption = (metric: FalconMetric, unit?: string) =>
    [
      unit ? `${t(`nodeView.metric.${metric}`)} (${unit})` : t(`nodeView.metric.${metric}`),
      fuse.phase,
      currentDevice(fuse),
    ]
      .filter(Boolean)
      .join(' · ')

  return (
    <>
      <div role="group" aria-label={t('nodeView.fuses')} className="flex flex-wrap gap-2">
        {options.map((option) => (
          <ToggleChip
            key={option.fuse.id}
            label={label(option)}
            isActive={option.fuse.id === fuse.id}
            onClick={() => setChosenId(option.fuse.id)}
          />
        ))}
      </div>
      <p className="text-xs text-text-secondary">{t('nodeView.customId', { id: fuse.id })}</p>

      {fuse.points.length === 0 ? (
        <p className="text-sm text-text-secondary">{t('nodeView.emptyFuse')}</p>
      ) : (
        CHARTS.map(({ metric, unit, color }) => (
          <TelemetryChart
            key={metric}
            title={caption(metric, unit)}
            rows={chartRows([fuse], metric)}
            dataKey={fuse.id}
            color={color}
            replacementTimes={replacements.map((r) => r.at.getTime())}
            levels={
              metric === 'state'
                ? { high: t('nodeDetail.fuseState.CLOSED'), low: t('nodeDetail.fuseState.OPEN') }
                : metric === 'voltage'
                  ? { high: t('nodeDetail.voltage.present'), low: t('nodeDetail.voltage.absent') }
                  : undefined
            }
          />
        ))
      )}

      {replacements.length > 0 && (
        <section
          aria-label={t('nodeView.replacements.title')}
          className="rounded-lg border border-border-default bg-bg-surface-alt p-3"
        >
          <h3 className="text-sm font-semibold text-text-heading">
            {t('nodeView.replacements.title')}
          </h3>
          <ul className="flex flex-col gap-1 text-sm text-text-primary">
            {replacements.map((r) => (
              <li key={r.at.getTime()}>
                {t('nodeView.replacements.item', {
                  previous: r.previousDeviceId,
                  next: r.newDeviceId,
                  date: formatDateTime(r.at, i18n.language),
                })}
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  )
}
