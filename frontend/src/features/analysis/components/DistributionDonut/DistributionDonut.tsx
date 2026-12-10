/** DistributionDonut — donut with the total in its centre and a legend of count and share per slice (Figma: Chart Card · Phase / Load distribution). */
import type { ReactNode } from 'react'
import { Cell, Pie, PieChart } from 'recharts'
import { CHART_COLORS } from '../../model/history.constants'

export interface DonutSlice {
  key: string
  value: number
  /** Whole-number share in percent. */
  share: number
  /** CSS color of the slice (a semantic token: SVG attributes cannot take Tailwind classes). */
  color: string
  /** Tailwind class of the legend square, same color as the slice. */
  swatchClassName: string
  label: ReactNode
}

export interface DistributionDonutProps {
  slices: DonutSlice[]
  /** Read by screen readers instead of the drawing. */
  chartLabel: string
  /** Word under the total, e.g. "Total". */
  totalLabel: string
  /** Line under the chart, e.g. what was left out of it. */
  note?: string
  expanded: boolean
}

const DONUT_SIZE = 160
const OUTER_RADIUS = 64
const INNER_RADIUS = 40
const SLICE_GAP = 2
/** Figma starts the first slice at 12 o'clock and goes clockwise. */
const START_ANGLE = 90
const END_ANGLE = -270

export function DistributionDonut({
  slices,
  chartLabel,
  totalLabel,
  note,
  expanded,
}: DistributionDonutProps) {
  const scale = expanded ? 1.5 : 1

  return (
    <div className="flex flex-1 flex-wrap content-center items-center justify-center gap-x-8 gap-y-2">
      <div className="relative shrink-0">
        <PieChart
          width={DONUT_SIZE * scale}
          height={DONUT_SIZE * scale}
          role="img"
          aria-label={chartLabel}
        >
          <Pie
            data={slices}
            dataKey="value"
            nameKey="key"
            innerRadius={INNER_RADIUS * scale}
            outerRadius={OUTER_RADIUS * scale}
            startAngle={START_ANGLE}
            endAngle={END_ANGLE}
            stroke={CHART_COLORS.surface}
            strokeWidth={SLICE_GAP}
            isAnimationActive={false}
          >
            {slices.map(({ key, color }) => (
              <Cell key={key} fill={color} />
            ))}
          </Pie>
        </PieChart>
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center"
        >
          <span className="text-lg font-semibold leading-tight text-text-heading tabular-nums">
            {slices.reduce((total, slice) => total + slice.value, 0)}
          </span>
          <span className="text-xs text-text-secondary">{totalLabel}</span>
        </div>
      </div>
      <ul className="grid grid-cols-[auto_1fr_auto] items-center gap-x-2 gap-y-3">
        {slices.map(({ key, value, share, swatchClassName, label }) => (
          <li key={key} className="col-span-3 grid grid-cols-subgrid items-center text-label">
            <span aria-hidden="true" className={`size-2.5 rounded-[3px] ${swatchClassName}`} />
            <span className="font-medium text-text-primary">{label}</span>
            <span className="text-end font-semibold whitespace-pre text-text-secondary tabular-nums">
              {`${value}  (${share}%)`}
            </span>
          </li>
        ))}
      </ul>
      {note && <p className="basis-full text-center text-xs text-text-secondary">{note}</p>}
    </div>
  )
}
