/** TransformerIndicatorsPanel organism — transformer load distribution and the critical transformers ranking (US22 · F-71). Its two cards go in the page's chart grid. */
import type { UseQueryResult } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Icon } from '@/design-system/atoms'
import { cn } from '@/utils/cn'
import { useTransformerIndicatorsQuery } from '../../hooks/useTransformerIndicatorsQuery'
import type { DateRange, ScopeFilter } from '../../model/history.types'
import { formatPercent } from '../../model/indicatorFormat'
import { RANKING_ROWS } from '../../model/indicators.constants'
import { isAboveThreshold, loadDistribution } from '../../model/loadBands'
import type {
  TransformerIndicators,
  TransformerPeaks,
  TransformerThresholds,
} from '../../model/transformers.types'
import { ChartCard, type ChartCardStatus } from '../ChartCard/ChartCard'
import { LoadDistributionChart } from '../LoadDistributionChart/LoadDistributionChart'
import { RankingTable } from '../RankingTable/RankingTable'

export interface TransformerIndicatorsPanelProps {
  range: DateRange | null
  scope: ScopeFilter
}

/** Shown for a value the period has no reading of. */
const NO_VALUE = '—'

interface PeakValueProps {
  value: number | null
  threshold: number | null
  locale: string
  /** Hidden text read after a value above its threshold. */
  aboveLabel: string
}

/** A peak value; above its threshold it turns red and gets an icon and a hidden text, so color is never the only cue. */
function PeakValue({ value, threshold, locale, aboveLabel }: PeakValueProps) {
  if (value === null) return NO_VALUE
  const isAbove = isAboveThreshold(value, threshold)
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 tabular-nums',
        isAbove && 'font-semibold text-status-critical'
      )}
    >
      {formatPercent(value, locale)}
      {isAbove && (
        <>
          <Icon name="alert" size="xs" />
          <span className="sr-only">{aboveLabel}</span>
        </>
      )}
    </span>
  )
}

const hasLoad = ({ transformers }: TransformerIndicators) =>
  transformers.some((transformer) => transformer.loadPercent !== null)
const hasReadings = ({ transformers }: TransformerIndicators) =>
  transformers.some((transformer) => transformer.hasData)

function statusOf(
  { isError, data }: UseQueryResult<TransformerIndicators>,
  hasRows: (indicators: TransformerIndicators) => boolean
): ChartCardStatus {
  if (isError) return 'error'
  if (!data) return 'loading'
  return hasRows(data) ? 'ready' : 'empty'
}

export function TransformerIndicatorsPanel({ range, scope }: TransformerIndicatorsPanelProps) {
  const { t, i18n } = useTranslation('analysis')
  const query = useTransformerIndicatorsQuery(range, scope)
  const indicators = query.data
  const locale = i18n.language
  const card = {
    onRetry: () => void query.refetch(),
    emptyText: t('transformers.empty'),
  }

  const percent = (value: number) => formatPercent(value, locale)
  const thresholdsNote = ({
    overloadPercent,
    voltageUnbalancePercent,
    currentUnbalancePercent,
  }: TransformerThresholds) =>
    t('transformers.critical.thresholds', {
      overload: percent(overloadPercent),
      voltage: percent(voltageUnbalancePercent),
      current:
        currentUnbalancePercent === null
          ? t('transformers.critical.noThreshold')
          : percent(currentUnbalancePercent),
    })

  // The card shows the five most critical, as in Figma; the expanded view shows every one with readings.
  const rowsOf = ({ transformers, thresholds }: TransformerIndicators, expanded: boolean) => {
    const withReadings = transformers.filter((transformer) => transformer.hasData)
    const peak = (value: number | null, threshold: number | null) => (
      <PeakValue
        value={value}
        threshold={threshold}
        locale={locale}
        aboveLabel={t('transformers.critical.aboveThreshold')}
      />
    )
    return (expanded ? withReadings : withReadings.slice(0, RANKING_ROWS)).map(
      (transformer: TransformerPeaks) => ({
        key: transformer.id,
        cells: [
          transformer.id,
          peak(transformer.loadPercent, thresholds.overloadPercent),
          peak(transformer.voltageUnbalancePercent, thresholds.voltageUnbalancePercent),
          peak(transformer.currentUnbalancePercent, thresholds.currentUnbalancePercent),
        ],
      })
    )
  }

  return (
    <>
      <ChartCard
        title={t('transformers.load.title')}
        subtitle={t('transformers.load.subtitle')}
        status={statusOf(query, hasLoad)}
        {...card}
      >
        {(expanded) =>
          indicators && (
            <LoadDistributionChart
              distribution={loadDistribution(
                indicators.transformers,
                indicators.thresholds.overloadPercent
              )}
              overloadPercent={indicators.thresholds.overloadPercent}
              expanded={expanded}
            />
          )
        }
      </ChartCard>
      <ChartCard
        title={t('transformers.critical.title')}
        subtitle={t('transformers.critical.subtitle')}
        status={statusOf(query, hasReadings)}
        {...card}
      >
        {(expanded) =>
          indicators && (
            <div className="flex flex-col gap-3">
              <RankingTable
                caption={t('transformers.critical.title')}
                columns={['transformer', 'peakLoad', 'voltageUnbalance', 'currentUnbalance'].map(
                  (column) => t(`transformers.critical.column.${column}`)
                )}
                rows={rowsOf(indicators, expanded)}
                expanded={expanded}
              />
              <p className="text-xs text-text-secondary">{thresholdsNote(indicators.thresholds)}</p>
            </div>
          )
        }
      </ChartCard>
    </>
  )
}
