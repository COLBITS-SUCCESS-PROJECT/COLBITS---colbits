/** Historical Analysis page — fault trend, phase distribution, fault indicators and transformer indicators, with the optional minimum-duration filter (US20, US21, US22, US28 · F-52 to F-54, F-64 to F-71). */
import { useTranslation } from 'react-i18next'
import { ChartCard, type ChartCardStatus } from '../components/ChartCard/ChartCard'
import { FaultTrendChart } from '../components/FaultTrendChart/FaultTrendChart'
import { IndicatorsPanel } from '../components/IndicatorsPanel/IndicatorsPanel'
import { PhaseDistributionChart } from '../components/PhaseDistributionChart/PhaseDistributionChart'
import { TransformerIndicatorsPanel } from '../components/TransformerIndicatorsPanel/TransformerIndicatorsPanel'
import { useFaultHistoryQuery } from '../hooks/useFaultHistoryQuery'
import type { HistoryFilters } from '../hooks/useHistoryFilters'
import { useMinDurationTexts } from '../hooks/useMinDurationTexts'
import { PHASE_CLASSIFICATIONS } from '../model/history.constants'
import type { HistorySummary } from '../model/history.types'

type Section = 'trend' | 'phase'

const HAS_DATA: Record<Section, (summary: HistorySummary) => boolean> = {
  trend: ({ totals }) => totals.fuseOpenings + totals.voltageAbsences > 0,
  phase: ({ phaseDistribution, unclassified }) =>
    !!phaseDistribution &&
    (unclassified > 0 || PHASE_CLASSIFICATIONS.some((key) => phaseDistribution[key] > 0)),
}

interface HistoricalAnalysisPageProps {
  filters: HistoryFilters
}

export function HistoricalAnalysisPage({ filters }: HistoricalAnalysisPageProps) {
  const { t } = useTranslation('analysis')
  const history = useFaultHistoryQuery(filters.range, filters.scope, filters.minDurationFilter)
  const durationTexts = useMinDurationTexts(history.data?.minimumDuration)

  const summary = history.data
  const statusOf = (section: Section): ChartCardStatus => {
    if (history.isError) return 'error'
    if (!summary) return 'loading'
    if (section === 'phase' && !summary.phaseDistribution) return 'unavailable'
    return HAS_DATA[section](summary) ? 'ready' : 'empty'
  }
  const retry = () => void history.refetch()

  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,27rem),1fr))] gap-5">
      <ChartCard
        title={t('trend.title')}
        // Only the fuse openings are filtered: the voltage alarms keep their count.
        subtitle={durationTexts.subtitle(
          `trend.subtitle.${summary?.interval ?? 'DAY'}`,
          'trend.minDurationOnly'
        )}
        status={statusOf('trend')}
        onRetry={retry}
      >
        {(expanded) => summary && <FaultTrendChart summary={summary} expanded={expanded} />}
      </ChartCard>
      <ChartCard
        title={t('phase.title')}
        subtitle={durationTexts.subtitle('phase.subtitle')}
        status={statusOf('phase')}
        onRetry={retry}
        emptyText={durationTexts.emptyText}
      >
        {(expanded) =>
          summary?.phaseDistribution && (
            <PhaseDistributionChart
              distribution={summary.phaseDistribution}
              unclassified={summary.unclassified}
              expanded={expanded}
            />
          )
        }
      </ChartCard>
      <IndicatorsPanel
        range={filters.range}
        scope={filters.scope}
        minDurationFilter={filters.minDurationFilter}
      />
      <TransformerIndicatorsPanel range={filters.range} scope={filters.scope} />
    </div>
  )
}