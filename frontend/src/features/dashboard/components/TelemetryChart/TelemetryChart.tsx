/** TelemetryChart — one time-series chart of one Falcon variable of one fuse (Recharts only, AGENT.md §1). */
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

export interface TelemetryChartProps {
  /** Heading above the chart, e.g. "Estado del fusible · R · FAL-00412". */
  title: string
  rows: ChartRow[]
  /** Key of the value in each row (the fuse id). */
  dataKey: string
  /** CSS color of the line. */
  color: string
  /** Times at which the Falcon of the fuse was replaced, drawn as a vertical line. */
  replacementTimes: number[]
  /** Binary variable (fuse state, voltage presence): two labelled levels, drawn as steps. */
  levels?: { high: string; low: string }
}

const CHART_HEIGHT = 120

export function TelemetryChart({
  title,
  rows,
  dataKey,
  color,
  replacementTimes,
  levels,
}: TelemetryChartProps) {
  const { t, i18n } = useTranslation('dashboard')
  const captionId = useId()
  const time = (value: number) => formatDateTime(new Date(value), i18n.language, 'short')

  return (
    <figure aria-labelledby={captionId} className="flex flex-col gap-1">
      <figcaption id={captionId} className="text-sm font-semibold text-text-heading">
        {title}
      </figcaption>

      <div
        style={{ height: CHART_HEIGHT }}
        role="img"
        aria-label={t('nodeView.chartLabel', { title })}
      >
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={rows} margin={{ top: 4, right: 4, bottom: 0, left: 0 }}>
            <CartesianGrid stroke="var(--color-border-default)" vertical={false} />
            <XAxis
              dataKey="time"
              type="number"
              scale="time"
              domain={['dataMin', 'dataMax']}
              tickFormatter={time}
              tick={{ fontSize: 10 }}
              minTickGap={56}
              tickLine={false}
            />
            <YAxis
              width={levels ? 48 : 36}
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
              formatter={(value) => [
                levels ? (value === 1 ? levels.high : levels.low) : String(value),
                '',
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
            <Line
              dataKey={dataKey}
              type={levels ? 'stepAfter' : 'monotone'}
              stroke={color}
              strokeWidth={2}
              dot={false}
              connectNulls={false}
              isAnimationActive={false}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </figure>
  )
}
