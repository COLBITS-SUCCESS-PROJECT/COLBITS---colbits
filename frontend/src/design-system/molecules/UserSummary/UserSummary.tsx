/**
 * UserSummary molecule — avatar, name, role, change password and logout for the navy sidebar footer
 * (Figma: Sidebar → User; the change password button is not in Figma).
 */
import { Avatar, Icon, type IconName } from '@/design-system/atoms'
import { cn } from '@/utils/cn'

export interface UserSummaryProps {
  name: string
  roleLabel: string
  avatarUrl?: string
  logoutLabel: string
  onLogout: () => void
  /** Shown with `onChangePassword`: accessible name of the change password button (F-05). */
  changePasswordLabel?: string
  onChangePassword?: () => void
  className?: string
  /** Avatar and buttons stacked, name and role only for screen readers (collapsed sidebar). */
  isCollapsed?: boolean
}

interface FooterButtonProps {
  icon: IconName
  label: string
  onClick: () => void
}

function FooterButton({ icon, label, onClick }: FooterButtonProps) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className="inline-flex size-11 shrink-0 items-center justify-center rounded-lg text-nav-text transition-colors hover:bg-nav-item-active/50 hover:text-nav-text-active focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-nav-text-active"
    >
      <Icon name={icon} size="md" />
    </button>
  )
}

export function UserSummary({
  name,
  roleLabel,
  avatarUrl,
  logoutLabel,
  onLogout,
  changePasswordLabel,
  onChangePassword,
  className,
  isCollapsed = false,
}: UserSummaryProps) {
  return (
    <div
      className={cn(
        'flex items-center gap-2.5 pt-3 pb-1',
        isCollapsed ? 'flex-col px-0' : 'px-2',
        className
      )}
    >
      <Avatar name={name} imageUrl={avatarUrl} />
      <div className={isCollapsed ? 'sr-only' : 'flex min-w-0 flex-1 flex-col gap-0.5'}>
        <span className="truncate text-label font-semibold text-nav-text-active">{name}</span>
        <span className="truncate text-overline text-nav-text">{roleLabel}</span>
      </div>
      <div className={cn('flex shrink-0', isCollapsed && 'flex-col')}>
        {onChangePassword && changePasswordLabel && (
          <FooterButton icon="key" label={changePasswordLabel} onClick={onChangePassword} />
        )}
        <FooterButton icon="logout" label={logoutLabel} onClick={onLogout} />
      </div>
    </div>
  )
}
