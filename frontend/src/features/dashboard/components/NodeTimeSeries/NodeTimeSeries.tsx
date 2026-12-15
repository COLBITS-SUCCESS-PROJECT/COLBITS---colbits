/**
 * NodeTimeSeries — telemetry history of the node in the Time series tab of the node panel
 * (F-28, F-72, F-75): the Falcon charts of its fuses and the SMAC charts of each transformer.
 */
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Skeleton, ToggleChip } from '@/design-system/atoms'
import { ApiError } from '@/services/http/httpClient'
import { formatDateTime } from '@/utils/formatDateTime'
import { useNodeTelemetryQuery } from '../../hooks/useNodeTelemetryQuery'
import {
  SMAC_LINES,
  chartRows,
  hasRecords,
  replacementsOf,
  smacRows,
} from '../../model/nodeTelemetry.rules'
import {
  DEFAULT_TIME_WINDOW,
  TIME_WINDOWS,
  type DeviceReplacement,
  type FalconMetric,
  type FuseSeries,
  type NodeTelemetry,
  type SmacMetric,
  type TimeWindow,
  type TransformerSeries,
} from '../../model/nodeTelemetry.types'
import { BinaryLanesChart, TelemetryChart } from '../TelemetryChart/TelemetryChart'

export interface NodeTimeSeriesProps {
  nodeId: string
}

const SKELETON_CHARTS = 4
const FALCON_SOURCE = 'falcon'

/** Binary Falcon variables: one chart per fuse set, one lane per fuse (F-72). */
const BINARY_CHARTS: Array<{ metric: Extract<FalconMetric, 'state' | 'voltage'>; color: string }> =
  [
    { metric: 'state', color: 'var(--color-red-500)' },
    { metric: 'voltage', color: 'var(--color-blue-500)' },
  ]

/** Measured Falcon variables: one chart each, one line per fuse. */
const MEASURED_CHARTS: Array<{ metric: FalconMetric; unit: string }> = [
  { metric: 'temperature', unit: '°C' },
  { metric: 'supercaps', unit: '%' },
  { metric: 'solar', unit: 'V' },
  { metric: 'inclination', unit: '°' },
]

/** Colour of each fuse line, by its position in the node. */
const FUSE_COLORS = [
  'var(--color-red-500)',
  'var(--color-yellow-500)',
  'var(--color-blue-500)',
  'var(--color-green-500)',
  'var(--color-navy-700)',
  'var(--color-slate-400)',
]

/** The five SMAC charts of F-72, in the order of the design. Units as in the backend (V, A, %). */
const SMAC_CHARTS: SmacMetric[] = ['voltage', 'current', 'power', 'powerFactor', 'load']

const SMAC_LINE_COLORS: Record<string, string> = {
  phaseA: 'var(--color-red-500)',
  phaseB: 'var(--color-yellow-500)',
  phaseC: 'var(--color-blue-500)',
  neutral: 'var(--color-slate-400)',
  active: 'var(--color-navy-700)',
  reactive: 'var(--color-blue-500)',
  apparent: 'var(--color-slate-400)',
  load: 'var(--color-red-500)',
  currentUnbalance: 'var(--color-yellow-500)',
  voltageUnbalance: 'var(--color-blue-500)',
}

/** Device currently installed on a fuse or transformer: the one of its last record. */
function currentDevice(element: { points: Array<{ deviceId: string }> }): string | null {
  return element.points[element.points.length - 1]?.deviceId ?? null
}

const label = (...parts: Array<string | null>) => parts.filter(Boolean).join(' · ')

export function NodeTimeSeries({ nodeId }: NodeTimeSeriesProps) {
  const { t } = useTranslation('dashboard')
  const [window, setWindow] = useState<TimeWindow>(DEFAULT_TIME_WINDOW)
  const telemetry = useNodeTelemetryQuery(nodeId, window)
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

      {telemetry.data && <DeviceCharts telemetry={telemetry.data} />}
    </div>
  )
}

/** Chooses between the Falcon charts of the fuses and the SMAC charts of one transformer. */
function DeviceCharts({ telemetry }: { telemetry: NodeTelemetry }) {
  const { t } = useTranslation('dashboard')
  const [chosen, setChosen] = useState<string | null>(null)
  const fuses = telemetry.fuseSets.flatMap((set) => set.fuses)
  const { transformers } = telemetry

  if (!hasRecords(fuses) && !hasRecords(transformers)) {
    return <p className="text-sm text-text-secondary">{t('nodeView.empty')}</p>
  }

  const sources = [
    ...(fuses.length > 0 ? [FALCON_SOURCE] : []),
    ...transformers.map((transformer) => transformer.id),
  ]
  // The Falcon charts first, unless only a transformer has records, until the user picks one.
  const selected =
    (chosen !== null && sources.includes(chosen) ? chosen : null) ??
    (hasRecords(fuses)
      ? FALCON_SOURCE
      : (transformers.find((transformer) => transformer.points.length > 0)?.id ?? sources[0]))
  const transformer = transformers.find((candidate) => candidate.id === selected)

  return (
    <>
      <div role="group" aria-label={t('nodeView.devices')} className="flex flex-wrap gap-2">
        {sources.map((source) => {
          const smac = transformers.find((candidate) => candidate.id === source)
          return (
            <ToggleChip
              key={source}
              label={smac ? label(currentDevice(smac), smac.id) : t('nodeView.source.falcon')}
              isActive={source === selected}
              onClick={() => setChosen(source)}
            />
          )
        })}
      </div>

      {transformer ? (
        <SmacCharts transformer={transformer} telemetry={telemetry} />
      ) : (
        <FalconCharts telemetry={telemetry} />
      )}
    </>
  )
}

/** F-72: fuse state and voltage presence per fuse set, then the measured variables per fuse. */
function FalconCharts({ telemetry }: { telemetry: NodeTelemetry }) {
  const { t } = useTranslation('dashboard')
  const domain: [number, number] = [telemetry.from.getTime(), telemetry.to.getTime()]
  const multipleSets = telemetry.fuseSets.length > 1
  const branchOf = (branch: string | null) =>
    multipleSets && branch ? t('nodeView.set', { set: branch }) : null
  const fuses = telemetry.fuseSets.flatMap((set) =>
    set.fuses.map((fuse) => ({ fuse, branch: multipleSets ? set.branch : null }))
  )
  const fuseName = (fuse: FuseSeries, branch: string | null) =>
    label(branch, fuse.phase, currentDevice(fuse))
  const replacementTimes = (series: FuseSeries[]) =>
    series.flatMap((fuse) => replacementsOf(fuse).map((r) => r.at.getTime()))
  const levels = {
    state: { high: t('nodeDetail.fuseState.CLOSED'), low: t('nodeDetail.fuseState.OPEN') },
    voltage: { high: t('nodeDetail.voltage.present'), low: t('nodeDetail.voltage.absent') },
  }

  return (
    <>
      <p className="text-xs text-text-secondary">{t('nodeView.falconCaption')}</p>

      {BINARY_CHARTS.map(({ metric, color }) =>
        telemetry.fuseSets.map((set) => (
          <BinaryLanesChart
            key={`${metric}-${set.id}`}
            title={label(t(`nodeView.metric.${metric}`), branchOf(set.branch))}
            levels={levels[metric]}
            color={color}
            domain={domain}
            emptyLane={t('nodeView.emptyLane')}
            lanes={set.fuses.map((fuse) => ({
              key: fuse.id,
              label: fuseName(fuse, null),
              rows: chartRows([fuse], metric),
              replacementTimes: replacementTimes([fuse]),
            }))}
          />
        ))
      )}

      {MEASURED_CHARTS.map(({ metric, unit }) => (
        <TelemetryChart
          key={metric}
          title={`${t(`nodeView.metric.${metric}`)} (${unit})`}
          rows={chartRows(
            fuses.map(({ fuse }) => fuse),
            metric
          )}
          lines={fuses.map(({ fuse, branch }, index) => ({
            dataKey: fuse.id,
            name: fuseName(fuse, branch),
            color: FUSE_COLORS[index % FUSE_COLORS.length],
          }))}
          replacementTimes={replacementTimes(fuses.map(({ fuse }) => fuse))}
          domain={domain}
        />
      ))}

      <Replacements replacements={fuses.flatMap(({ fuse }) => replacementsOf(fuse))} />
    </>
  )
}

/** F-72: the SMAC variables of one transformer, from the series aligned by the backend (F-73). */
function SmacCharts({
  transformer,
  telemetry,
}: {
  transformer: TransformerSeries
  telemetry: NodeTelemetry
}) {
  const { t } = useTranslation('dashboard')
  const replacements = replacementsOf(transformer)
  const device = currentDevice(transformer)

  return (
    <>
      <p className="text-xs text-text-secondary">
        {t('nodeView.customId', { id: transformer.id })}
      </p>

      {transformer.points.length === 0 ? (
        <p className="text-sm text-text-secondary">{t('nodeView.emptyTransformer')}</p>
      ) : (
        SMAC_CHARTS.map((metric) => (
          <TelemetryChart
            key={metric}
            title={label(t(`nodeView.smac.${metric}`), device)}
            rows={smacRows(transformer.points, metric)}
            lines={SMAC_LINES[metric].map((line) => ({
              dataKey: line.key,
              name: t(`nodeView.smacLine.${line.key}`),
              color: SMAC_LINE_COLORS[line.key],
            }))}
            replacementTimes={replacements.map((r) => r.at.getTime())}
            domain={[telemetry.from.getTime(), telemetry.to.getTime()]}
          />
        ))
      )}

      <Replacements replacements={replacements} />
    </>
  )
}

/** Which device replaced which: the series above stay continuous across them (F-75). */
function Replacements({ replacements }: { replacements: DeviceReplacement[] }) {
  const { t, i18n } = useTranslation('dashboard')
  if (replacements.length === 0) return null
  return (
    <section
      aria-label={t('nodeView.replacements.title')}
      className="rounded-lg border border-border-default bg-bg-surface-alt p-3"
    >
      <h3 className="text-sm font-semibold text-text-heading">
        {t('nodeView.replacements.title')}
      </h3>
      <ul className="flex flex-col gap-1 text-sm text-text-primary">
        {replacements.map((r) => (
          <li key={`${r.elementId}-${r.at.getTime()}`}>
            {t('nodeView.replacements.item', {
              element: r.elementId,
              previous: r.previousDeviceId,
              next: r.newDeviceId,
              date: formatDateTime(r.at, i18n.language),
            })}
          </li>
        ))}
      </ul>
    </section>
  )
}
