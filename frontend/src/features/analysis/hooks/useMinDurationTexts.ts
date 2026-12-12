/** useMinDurationTexts — card note and empty text that declare the minimum-duration filter while the data on screen was filtered (F-54, F-69). */
import { useTranslation } from 'react-i18next'
import type { MinimumDurationFilter } from '../model/history.types'
import { formatSeconds } from '../model/indicatorFormat'

/** "solo fallas de más de {{duration}}"; a card can name what it filters with its own key. */
const DEFAULT_ONLY_KEY = 'indicators.minDuration.only'

export interface MinDurationTexts {
  /** The subtitle of `key`, followed by "· solo fallas de más de 1 min" while the filter is applied. */
  subtitle: (key: string, onlyKey?: string) => string
  /** Empty-state text while the filter is applied; `undefined` keeps the card's own. */
  emptyText: string | undefined
}

/** The texts follow the data on screen, which says whether the filter was applied to it and with which threshold. */
export function useMinDurationTexts(
  filter: MinimumDurationFilter | null | undefined
): MinDurationTexts {
  const { t, i18n } = useTranslation('analysis')
  const duration = filter?.isActive ? formatSeconds(filter.thresholdSeconds, i18n.language) : null

  return {
    subtitle: (key, onlyKey = DEFAULT_ONLY_KEY) =>
      duration === null ? t(key) : `${t(key)} · ${t(onlyKey, { duration })}`,
    emptyText: duration === null ? undefined : t('indicators.minDuration.empty', { duration }),
  }
}
