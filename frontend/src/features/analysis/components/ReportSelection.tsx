/** Preview of the active request parameters before a report is generated. */
import { useTranslation } from 'react-i18next'
import { useAuthStore } from '@/stores/auth.store'
import type { HistoryFilters } from '../hooks/useHistoryFilters'
import type { ScopeOptions } from '../model/scopeOptions'
import { ALL } from '../model/history.constants'

interface SelectionProps {
  filters: HistoryFilters
  options: ScopeOptions
}

export function ReportSelection({ filters, options }: SelectionProps) {
  const { t } = useTranslation('analysis')
  const requester = useAuthStore((state) => state.user?.name)
  const levels = ['zone', 'substation', 'circuit', 'node'] as const
  const scope = levels
    .filter((level) => filters.scope[level] !== ALL)
    .map((level) => {
      const value = filters.scope[level]
      const name = options[`${level}s`].find((option) => option.value === value)?.label ?? value
      return t('reportView.scopeItem', { level: t(`filters.${level}`), name })
    })
  const fields = [
    [t('reportView.requester'), requester],
    [t('filters.period'), filters.range && `${filters.range.from} – ${filters.range.to}`],
    [t('reportView.scope'), scope.join(' · ') || t('reportView.all')],
    [t('filters.minDuration'), t(filters.minDurationFilter ? 'reportView.on' : 'reportView.off')],
  ]
  return (
    <section className="rounded-xl border border-border-default bg-bg-surface p-5">
      <h2 className="font-semibold text-text-heading">{t('reportView.selection')}</h2>
      <dl className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {fields.map(([label, value]) => (
          <div key={label}>
            <dt className="text-xs text-text-secondary">{label}</dt>
            <dd className="mt-1 break-words text-sm font-medium">{value || '—'}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}
