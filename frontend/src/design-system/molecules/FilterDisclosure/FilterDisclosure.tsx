/** FilterDisclosure molecule — on phones, filters fold behind a summary button; from `md` up they are always shown (same pattern as the Map Toolbar's location filters). */
import { useId, useState, type ReactNode } from 'react'
import { Icon } from '@/design-system/atoms'
import { cn } from '@/utils/cn'

export interface FilterDisclosureProps {
  /** Visible text of the button, e.g. "Filters · Last week". */
  summary: string
  /** Accessible name of the button while the filters are hidden. */
  showLabel: string
  /** Accessible name of the button while the filters are shown. */
  hideLabel: string
  /** Start unfolded on phones too. */
  defaultOpen?: boolean
  className?: string
  /** Classes of the button. */
  buttonClassName?: string
  children: ReactNode
}

export function FilterDisclosure({
  summary,
  showLabel,
  hideLabel,
  defaultOpen = false,
  className,
  buttonClassName,
  children,
}: FilterDisclosureProps) {
  const [isOpen, setIsOpen] = useState(defaultOpen)
  const panelId = `filters-${useId()}`

  return (
    <>
      <button
        type="button"
        aria-label={isOpen ? hideLabel : showLabel}
        aria-controls={panelId}
        aria-expanded={isOpen}
        onClick={() => setIsOpen((open) => !open)}
        className={cn(
          'touch-target inline-flex min-h-11 min-w-0 items-center gap-2 rounded-lg border border-border-default bg-bg-surface px-3 text-left text-sm font-medium text-action-secondary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-border-focus md:hidden',
          buttonClassName
        )}
      >
        <Icon name="filter" size="md" className="shrink-0" />
        <span className="min-w-0 flex-1 truncate">{summary}</span>
        <Icon
          name="chevron"
          size="sm"
          className={cn('shrink-0 transition-transform', isOpen && 'rotate-180')}
        />
      </button>
      <div id={panelId} className={cn(isOpen ? 'block' : 'hidden md:block', className)}>
        {children}
      </div>
    </>
  )
}
