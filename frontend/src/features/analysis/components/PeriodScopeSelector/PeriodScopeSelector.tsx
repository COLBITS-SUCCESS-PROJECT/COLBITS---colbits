/** PeriodScopeSelector organism — period chips / custom range above the scope selects and the minimum-duration filter, in one card (F-64, F-65, F-69 · Figma: Period & Scope Selector). */
import { useTranslation } from 'react-i18next'
import { Toggle } from '@/design-system/atoms'
import { FilterDisclosure } from '@/design-system/molecules'
import type { HistoryFilters } from '../../hooks/useHistoryFilters'
import { ALL } from '../../model/history.constants'
import type { ScopeOptions } from '../../model/scopeOptions'
import { PeriodSelector } from '../PeriodSelector/PeriodSelector'
import { ScopeFilterBar } from '../ScopeFilterBar/ScopeFilterBar'

export interface PeriodScopeSelectorProps {
  filters: HistoryFilters
  scopeOptions: ScopeOptions
  maxDate: string
  /** The scope list failed to load: the selects stay at "All", which is still the user's own scope. */
  hasScopeError: boolean
}

export function PeriodScopeSelector({
  filters,
  scopeOptions,
  maxDate,
  hasScopeError,
}: PeriodScopeSelectorProps) {
  const { t } = useTranslation('analysis')
  const { preset, range, scope, minDurationFilter } = filters
  const period =
    preset === 'CUSTOM' && range ? `${range.from} – ${range.to}` : t(`filters.preset.${preset}`)
  const activeFilters =
    Object.values(scope).filter((value) => value !== ALL).length + (minDurationFilter ? 1 : 0)

  return (
    <section
      aria-label={t('filters.label')}
      className="flex flex-col rounded-xl border border-border-default bg-bg-surface p-3 md:px-4.5 md:py-3.5"
    >
      {/* On phones the card folds into one summary button, so the content starts near the top. */}
      <FilterDisclosure
        summary={
          activeFilters > 0 ? t('filters.summary', { period, count: activeFilters }) : period
        }
        showLabel={t('filters.show')}
        hideLabel={t('filters.hide')}
        // An invalid custom range must stay in sight, with its error.
        defaultOpen={filters.rangeError !== null}
        buttonClassName="w-full"
        className="mt-3 md:mt-0"
      >
        <div className="flex flex-col gap-3">
          <PeriodSelector
            preset={preset}
            customRange={filters.customRange}
            rangeError={filters.rangeError}
            maxDate={maxDate}
            onPresetChange={filters.selectPreset}
            onDateChange={filters.setCustomDate}
          />
          <div className="flex flex-wrap items-end gap-x-5 gap-y-3">
            <div className="w-full xl:w-auto">
              <ScopeFilterBar
                scope={scope}
                options={scopeOptions}
                onChange={filters.setScopeLevel}
              />
            </div>
            {/* Clicking the text toggles too: a label activates the switch inside it. */}
            <label className="flex min-h-10 cursor-pointer items-center gap-2 text-xs text-text-primary">
              <Toggle
                isOn={minDurationFilter}
                onChange={filters.setMinDurationFilter}
                label={t('filters.minDuration')}
              />
              <span aria-hidden="true">{t('filters.minDuration')}</span>
            </label>
          </div>
          {hasScopeError && <p className="text-xs text-text-subtle">{t('filters.scopeError')}</p>}
        </div>
      </FilterDisclosure>
    </section>
  )
}
