/** Shared historical selection for analysis and report exports. */
import { Link, useMatch } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ROUTES } from '@/app/router/routes'
import { HistoricalAnalysisPage } from './pages/HistoricalAnalysisPage'
import { ReportSelection } from './components/ReportSelection'
import { useMemo, useState } from 'react'
import { HistoryDownloads } from './components/HistoryDownloads'
import { PeriodScopeSelector } from './components/PeriodScopeSelector/PeriodScopeSelector'
import { useHistoryFilters } from './hooks/useHistoryFilters'
import { useScopeNodesQuery } from './hooks/useScopeNodesQuery'
import { toIsoDate } from './model/periodRange'
import { deriveScopeOptions } from './model/scopeOptions'

export function AnalysisRoutes() {
  const { t } = useTranslation('analysis')
  const reports = Boolean(useMatch(ROUTES.reports + '/*'))
  const [today] = useState(() => new Date())
  const filters = useHistoryFilters(today)
  const nodesQuery = useScopeNodesQuery()
  const scopeOptions = useMemo(
    () => deriveScopeOptions(nodesQuery.data ?? [], filters.scope),
    [nodesQuery.data, filters.scope]
  )

  return (
    <div className="flex flex-col gap-5 p-4 lg:p-6">
      <PeriodScopeSelector
        filters={filters}
        scopeOptions={scopeOptions}
        maxDate={toIsoDate(today)}
        hasScopeError={nodesQuery.isError}
      />
      <HistoryDownloads
        cards={reports}
        key={JSON.stringify([reports, filters.range, filters.scope, filters.minDurationFilter])}
        range={filters.range}
        scope={filters.scope}
        minDurationFilter={filters.minDurationFilter}
      />
      {reports ? (
        <ReportSelection filters={filters} options={scopeOptions} />
      ) : (
        <>
          <Link
            to={ROUTES.reports}
            className="inline-flex min-h-11 w-fit items-center font-semibold text-action-link underline"
          >
            {t('reportView.open')}
          </Link>
          <HistoricalAnalysisPage filters={filters} />
        </>
      )}
    </div>
  )
}
