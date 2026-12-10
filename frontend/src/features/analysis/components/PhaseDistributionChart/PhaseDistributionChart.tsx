/** PhaseDistributionChart — donut of faults by single-, two- and three-phase classification, with count and share (F-67, Figma: Chart Card · Phase distribution). */
import { useTranslation } from 'react-i18next'
import { PHASE_CLASSIFICATIONS, PHASE_COLORS, PHASE_SWATCH } from '../../model/history.constants'
import type { PhaseClassification } from '../../model/history.types'
import { phaseShares } from '../../model/phaseShares'
import { DistributionDonut } from '../DistributionDonut/DistributionDonut'

export interface PhaseDistributionChartProps {
  unclassified?: number
  expanded?: boolean
  distribution: Record<PhaseClassification, number>
}

export function PhaseDistributionChart({
  distribution,
  unclassified = 0,
  expanded = false,
}: PhaseDistributionChartProps) {
  const { t } = useTranslation('analysis')
  const shares = phaseShares(distribution)

  return (
    <DistributionDonut
      slices={PHASE_CLASSIFICATIONS.map((key) => ({
        key,
        value: distribution[key],
        share: shares[key],
        color: PHASE_COLORS[key],
        swatchClassName: PHASE_SWATCH[key],
        label: t(`phase.${key}`),
      }))}
      chartLabel={t('phase.chartLabel', distribution)}
      totalLabel={t('phase.total')}
      note={unclassified > 0 ? t('phase.unclassified', { count: unclassified }) : undefined}
      expanded={expanded}
    />
  )
}
