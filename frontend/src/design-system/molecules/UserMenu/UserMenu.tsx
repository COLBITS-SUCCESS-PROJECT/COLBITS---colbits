/**
 * UserMenu molecule — the top bar avatar opens a small card with the user's name and role, change
 * password and logout (F-05, F-11). Not in Figma. A disclosure (button + list of buttons), so Tab
 * reaches every action; Escape and a click outside close it.
 */
import { useEffect, useId, useRef, useState } from 'react'
import { Avatar, Icon, type IconName } from '@/design-system/atoms'
import { cn } from '@/utils/cn'

export interface UserMenuProps {
  name: string
  roleLabel?: string
  avatarUrl?: string
  /** Accessible name of the avatar button. */
  label: string
  changePasswordLabel: string
  onChangePassword: () => void
  logoutLabel: string
  onLogout: () => void
  className?: string
}

interface MenuActionProps {
  icon: IconName
  label: string
  onClick: () => void
}

function MenuAction({ icon, label, onClick }: MenuActionProps) {
  return (
    <li>
      <button
        type="button"
        onClick={onClick}
        className="flex min-h-11 w-full items-center gap-3 rounded-lg px-3 text-left text-sm font-medium text-text-heading transition-colors hover:bg-bg-surface-alt focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-border-focus"
      >
        <Icon name={icon} size="md" className="text-text-subtle" />
        {label}
      </button>
    </li>
  )
}

export function UserMenu({
  name,
  roleLabel,
  avatarUrl,
  label,
  changePasswordLabel,
  onChangePassword,
  logoutLabel,
  onLogout,
  className,
}: UserMenuProps) {
  const [isOpen, setIsOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const panelId = useId()

  useEffect(() => {
    if (!isOpen) return
    function onPointerDown(event: PointerEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setIsOpen(false)
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      setIsOpen(false)
      triggerRef.current?.focus()
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [isOpen])

  const choose = (action: () => void) => () => {
    setIsOpen(false)
    action()
  }

  return (
    <div ref={rootRef} className={cn('relative', className)}>
      <button
        ref={triggerRef}
        type="button"
        aria-label={label}
        aria-expanded={isOpen}
        aria-controls={isOpen ? panelId : undefined}
        onClick={() => setIsOpen((open) => !open)}
        className="flex rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-border-focus"
      >
        <Avatar name={name} imageUrl={avatarUrl} />
      </button>
      {isOpen && (
        <div
          id={panelId}
          className="absolute top-full right-0 z-40 mt-2 w-60 rounded-xl border border-border-default bg-bg-surface p-2 shadow-card"
        >
          <div className="flex flex-col gap-0.5 px-3 pt-1.5 pb-2.5">
            <span className="truncate text-sm font-semibold text-text-heading">{name}</span>
            {roleLabel && <span className="truncate text-xs text-text-subtle">{roleLabel}</span>}
          </div>
          <ul className="flex flex-col gap-0.5 border-t border-border-default pt-2">
            <MenuAction
              icon="shield"
              label={changePasswordLabel}
              onClick={choose(onChangePassword)}
            />
            <MenuAction icon="logout" label={logoutLabel} onClick={choose(onLogout)} />
          </ul>
        </div>
      )}
    </div>
  )
}
