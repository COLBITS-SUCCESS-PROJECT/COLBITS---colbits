/** TelemetryChart — one time-series chart of the node view, with one or more lines (Recharts only, AGENT.md §1). */
import { useId } from 'react'
import { useTranslation } from 'react-i18next'
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { formatDateTime } from '@/utils/formatDateTime'
import type { ChartRow } from '../../model/nodeTelemetry.rules'

export interface ChartLine {
  /** Key of the value in each row. */
  dataKey: string
  /** Name in the legend and the tooltip, e.g. "Fase A" or "A · R · FAL-00409". */
  name: string
  /** CSS color of the line. */
  color: string
}

/** Binary variable (fuse state, voltage presence): two labelled levels, drawn as steps. */
export interface ChartLevels {
  high: string
  low: string
}

export interface TelemetryPlotProps {
  /** Accessible name of the plot. */
  label: string
  rows: ChartRow[]
  lines: ChartLine[]
  /** Times at which a device was replaced, drawn as a dashed vertical line. */
  replacementTimes: number[]
  /** Time window [from, to] in ms, so every chart of the view shares the same time axis. */
  domain: [number, number]
  levels?: ChartLevels
  height?: number
}

const CHART_HEIGHT = 120

/** The plot alone, without caption: used by TelemetryChart and by each lane of BinaryLanesChart. */
export function TelemetryPlot({
  label,
  rows,
  lines,
  replacementTimes,
  domain,
  levels,
  height = CHART_HEIGHT,
}: TelemetryPlotProps) {
  const { t, i18n } = useTranslation('dashboard')
  const time = (value: number) => formatDateTime(new Date(value), i18n.language, 'short')

  return (
    <div style={{ height }} role="img" aria-label={t('nodeView.chartLabel', { title: label })}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={rows} margin={{ top: 4, right: 4, bottom: 0, left: 0 }}>
          <CartesianGrid stroke="var(--color-border-default)" vertical={false} />
          <XAxis
            dataKey="time"
            type="number"
            scale="time"
            domain={domain}
            tickFormatter={time}
            tick={{ fontSize: 10 }}
            minTickGap={56}
            tickLine={false}
          />
          <YAxis
            width={levels ? 56 : 44}
            tick={{ fontSize: 10 }}
            tickLine={false}
            axisLine={false}
            {...(levels
              ? {
                  domain: [0, 1] as [number, number],
                  ticks: [0, 1],
                  tickFormatter: (value: number) => (value === 1 ? levels.high : levels.low),
                }
              : { domain: ['auto', 'auto'] as ['auto', 'auto'] })}
          />
          <Tooltip
            labelFormatter={(value) => time(Number(value))}
            formatter={(value, name) => [
              levels ? (value === 1 ? levels.high : levels.low) : String(value),
              String(name),
            ]}
          />
          {replacementTimes.map((at) => (
            <ReferenceLine
              key={at}
              x={at}
              stroke="var(--color-text-secondary)"
              strokeDasharray="4 3"
            />
          ))}
          {lines.map((line) => (
            <Line
              key={line.dataKey}
              dataKey={line.dataKey}
              name={line.name}
              type={levels ? 'stepAfter' : 'monotone'}
              stroke={line.color}
              strokeWidth={2}
              dot={false}
              connectNulls={false}
              isAnimationActive={false}
            />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </div>
  )
}

/** Colour key of the lines; only drawn when there is more than one. */
export function ChartLegend({ lines }: { lines: ChartLine[] }) {
  const { t } = useTranslation('dashboard')
  if (lines.length < 2) return null
  return (
    <ul
      aria-label={t('nodeView.legend')}
      className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-text-secondary"
    >
      {lines.map((line) => (
        <li key={line.dataKey} className="flex items-center gap-1">
          <span
            aria-hidden="true"
            className="inline-block h-0.5 w-3 rounded"
            style={{ backgroundColor: line.color }}
          />
          {line.name}
        </li>
      ))}
    </ul>
  )
}

export interface TelemetryChartProps extends Omit<TelemetryPlotProps, 'label' | 'height'> {
  /** Heading above the chart, e.g. "Tensiones por fase (V) · SMA-00218". */
  title: string
}

export function TelemetryChart({ title, lines, ...plot }: TelemetryChartProps) {
  const captionId = useId()
  return (
    <figure aria-labelledby={captionId} className="flex flex-col gap-1">
      <figcaption id={captionId} className="text-sm font-semibold text-text-heading">
        {title}
      </figcaption>
      <TelemetryPlot label={title} lines={lines} {...plot} />
      <ChartLegend lines={lines} />
    </figure>
  )
}

export interface BinaryLane {
  key: string
  /** Name of the lane, e.g. "R · FAL-00409". */
  label: string
  rows: ChartRow[]
  replacementTimes: number[]
}

export interface BinaryLanesChartProps {
  /** e.g. "Estado del fusible · Conjunto A". */
  title: string
  lanes: BinaryLane[]
  levels: ChartLevels
  color: string
  domain: [number, number]
  /** Text of a lane without records. */
  emptyLane: string
}

const LANE_HEIGHT = 56

/**
 * One chart of a binary variable for one fuse set, with one lane per fuse on a shared time axis:
 * the fuses of a set can be compared without their 0/1 lines hiding each other (F-72).
 */
export function BinaryLanesChart({
  title,
  lanes,
  levels,
  color,
  domain,
  emptyLane,
}: BinaryLanesChartProps) {
  const captionId = useId()
  return (
    <figure aria-labelledby={captionId} className="flex flex-col gap-1">
      <figcaption id={captionId} className="text-sm font-semibold text-text-heading">
        {title}
      </figcaption>
      <ul className="flex flex-col gap-1">
        {lanes.map((lane) => (
          <li key={lane.key} className="flex flex-col">
            <span className="text-xs text-text-secondary">{lane.label}</span>
            {lane.rows.length === 0 ? (
              <span className="text-xs text-text-secondary">{emptyLane}</span>
            ) : (
              <TelemetryPlot
                label={`${title} · ${lane.label}`}
                rows={lane.rows}
                lines={[{ dataKey: lane.key, name: lane.label, color }]}
                replacementTimes={lane.replacementTimes}
                domain={domain}
                levels={levels}
                height={LANE_HEIGHT}
              />
            )}
          </li>
        ))}
      </ul>
    </figure>
  )
}
