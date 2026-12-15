/** LoadDistributionChart — donut of the transformers by peak-load band, with count and share (F-71, Figma: Chart Card · Load distribution). */
import { useTranslation } from 'react-i18next'
import { formatNumber } from '../../model/indicatorFormat'
import {
  LOAD_BAND_COLORS,
  LOAD_BAND_SWATCH,
  LOAD_BANDS,
  LOAD_HIGH_FROM_PERCENT,
} from '../../model/transformers.constants'
import type { LoadDistribution } from '../../model/transformers.types'
import { DistributionDonut } from '../DistributionDonut/DistributionDonut'

export interface LoadDistributionChartProps {
  distribution: LoadDistribution
  /** Overload threshold of the service: where the top band starts (CL-05). */
  overloadPercent: number
  expanded?: boolean
}

export function LoadDistributionChart({
  distribution,
  overloadPercent,
  expanded = false,
}: LoadDistributionChartProps) {
  const { t, i18n } = useTranslation('analysis')
  const limits = {
    high: formatNumber(LOAD_HIGH_FROM_PERCENT, i18n.language),
    overload: formatNumber(overloadPercent, i18n.language),
  }

  return (
    <DistributionDonut
      slices={LOAD_BANDS.map((band) => ({
        key: band,
        value: distribution.counts[band],
        share: distribution.shares[band],
        color: LOAD_BAND_COLORS[band],
        swatchClassName: LOAD_BAND_SWATCH[band],
        label: (
          <>
            <span className="tabular-nums">{t(`transformers.load.range.${band}`, limits)}</span>
            {'  '}
            {t(`transformers.load.band.${band}`)}
          </>
        ),
      }))}
      chartLabel={t('transformers.load.chartLabel', distribution.counts)}
      totalLabel={t('transformers.load.total')}
      note={
        distribution.withoutLoad > 0
          ? t('transformers.load.withoutLoad', { count: distribution.withoutLoad })
          : undefined
      }
      expanded={expanded}
    />
  )
}
