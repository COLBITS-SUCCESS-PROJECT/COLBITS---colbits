/** AppShell layout â€” navy sidebar + top bar + page slot shared by every signed-in page (Figma: Template / App Shell). */
import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { MapAssistantAnchor } from '@/hooks/mapAssistantAnchor'
import { ChatbotWindow } from '@/features/chatbot/components/ChatbotWindow'
import { ChangePasswordDialog } from '@/features/auth'
import { Outlet, matchPath, useLocation, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useQueryClient } from '@tanstack/react-query'
import { IconButton, type IconName } from '@/design-system/atoms'
import { LanguageSwitch } from '@/design-system/molecules'
import { NavSidebar, TopBar } from '@/design-system/organisms'
import { useAuthStore, type UserRole } from '@/stores/auth.store'
import { isStale, useDataFreshnessStore } from '@/stores/dataFreshness.store'
import { useUiPreferencesStore } from '@/stores/uiPreferences.store'
import { useNow } from '@/hooks/useNow'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { useLanguage } from '@/hooks/useLanguage'
import { useLogout } from '@/hooks/useLogout'
import { useSessionKeepAlive } from '@/hooks/useSessionKeepAlive'
import { formatDateTime } from '@/utils/formatDateTime'
import { ROUTES } from '@/app/router/routes'
import { ENV } from '@/config/env'

interface ShellSection {
  to: string
  icon: IconName
  /** i18n key prefix in `common:` â€” `<key>.nav`, `<key>.title`, `<key>.subtitle`. */
  key: string
  /** Only these roles see the entry. Omit for every signed-in user. */
  roles?: UserRole[]
}

/** Sidebar entries and their top-bar titles (Figma: Sidebar Â· Live Monitoring / Historical Analysis / Reports). */
const SECTIONS: ShellSection[] = [
  { to: ROUTES.dashboard, icon: 'map', key: 'section.dashboard' },
  { to: ROUTES.analysis, icon: 'chart', key: 'section.analysis' },
  { to: ROUTES.reports, icon: 'file', key: 'section.reports' },
  // F-05 / US19 (Sprint 5): the administrator manages users and their scopes.
  { to: ROUTES.users, icon: 'users', key: 'section.users', roles: ['ADMIN'] },
]

export function AppShell() {
  const { t, i18n } = useTranslation('common')
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const queryClient = useQueryClient()
  const user = useAuthStore((state) => state.user)
  const { logout, isLoggingOut } = useLogout()
  useSessionKeepAlive()
  const lastSyncedAt = useDataFreshnessStore((state) => state.lastSyncedAt)
  const isInterrupted = useDataFreshnessStore((state) => state.isInterrupted)
  const now = useNow()
  const isMobileViewport = useMediaQuery('(max-width: 767px)')
  const [isMobileNavOpen, setIsMobileNavOpen] = useState(false)
  const [mapAnchor, setMapAnchor] = useState<HTMLDivElement | null>(null)
  const [assistantOpen, setAssistantOpen] = useState(false)
  const [isChangePasswordOpen, setIsChangePasswordOpen] = useState(false)
  const assistantLauncher = useRef<HTMLButtonElement>(null)
  const showAssistant = ENV.ENABLE_CHATBOT && Boolean(user)
  const closeAssistant = () => {
    setAssistantOpen(false)
    assistantLauncher.current?.focus()
  }
  const closeMobileNav = useCallback(() => setIsMobileNavOpen(false), [])
  // F-05: every signed-in user can replace their password (e.g. the temporary one) in a dialog
  // that floats over the current page, so the map stays where it was.
  const openChangePassword = useCallback(() => {
    setIsMobileNavOpen(false)
    setIsChangePasswordOpen(true)
  }, [])
  const closeChangePassword = useCallback(() => setIsChangePasswordOpen(false), [])

  useEffect(() => {
    if (!isMobileViewport) setIsMobileNavOpen(false)
  }, [isMobileViewport])
  const language = useLanguage()
  const sidebarCollapsed = useUiPreferencesStore((state) => state.sidebarCollapsed)
  const setSidebarCollapsed = useUiPreferencesStore((state) => state.setSidebarCollapsed)
  const sidebarWidth = useUiPreferencesStore((state) => state.sidebarWidth)
  const setSidebarWidth = useUiPreferencesStore((state) => state.setSidebarWidth)

  const visibleSections = SECTIONS.filter(
    (entry) => !entry.roles || (user !== null && entry.roles.includes(user.role))
  )
  const section = visibleSections.find((entry) => matchPath(`${entry.to}/*`, pathname))
  const stale = lastSyncedAt !== null && isStale(lastSyncedAt, now)
  // F-31: a failing map refresh turns the dot red at once, without waiting for the stale threshold.
  const freshness = isInterrupted ? 'interrupted' : stale ? 'stale' : 'live'

  // F-11: invalidate the token, forget the session, then replace the history entry so "back" stays on login.
  async function handleLogout() {
    if (isLoggingOut) return
    await logout()
    navigate(ROUTES.login, { replace: true })
  }

  const assistantButton = (
    <IconButton
      ref={assistantLauncher}
      icon="chat"
      tone="assistant"
      className="pointer-events-auto"
      label={t(assistantOpen ? 'chatbot:close' : 'chatbot:open')}
      title={t(assistantOpen ? 'chatbot:close' : 'chatbot:open')}
      aria-haspopup="dialog"
      aria-expanded={assistantOpen}
      aria-controls={assistantOpen ? 'assistant-panel' : undefined}
      onClick={() => setAssistantOpen((current) => !current)}
    />
  )
  return (
    <div className="flex h-dvh min-w-0 overflow-hidden bg-bg-page">
      <NavSidebar
        logoLabel={t('app.name')}
        navLabel={t('nav.label')}
        sectionLabel={t('nav.section')}
        items={visibleSections.map(({ to, icon, key }) => ({ to, icon, label: t(`${key}.nav`) }))}
        user={user ? { name: user.name, roleLabel: t(`role.${user.role}`) } : null}
        logoutLabel={t('nav.logout')}
        onLogout={handleLogout}
        changePasswordLabel={t('nav.changePassword')}
        onChangePassword={openChangePassword}
        closeLabel={t('nav.close')}
        isMobile={isMobileViewport}
        isMobileOpen={!isMobileViewport || isMobileNavOpen}
        onClose={closeMobileNav}
        isCollapsed={sidebarCollapsed}
        collapseLabel={t('nav.collapse')}
        expandLabel={t('nav.expand')}
        onToggleCollapse={() =>
          setSidebarCollapsed(!useUiPreferencesStore.getState().sidebarCollapsed)
        }
        width={sidebarWidth}
        onResize={setSidebarWidth}
        resizeLabel={t('nav.resize')}
      />
      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar
          title={section ? t(`${section.key}.title`) : t('app.name')}
          subtitle={section ? t(`${section.key}.subtitle`) : undefined}
          refresh={
            lastSyncedAt === null
              ? undefined
              : {
                  label: t('freshness.lastUpdate', {
                    time: formatDateTime(new Date(lastSyncedAt), i18n.language),
                  }),
                  isStale: freshness !== 'live',
                  statusLabel: t(`freshness.${freshness}`),
                  onRefresh: () => void queryClient.invalidateQueries(),
                  refreshLabel: t('freshness.refresh'),
                }
          }
          languageSwitch={
            <LanguageSwitch
              options={language.options}
              value={language.language}
              onChange={language.setLanguage}
              label={language.label}
            />
          }
          user={user ? { name: user.name, roleLabel: t(`role.${user.role}`) } : null}
          userMenu={{
            label: t('nav.userMenu'),
            changePasswordLabel: t('nav.changePassword'),
            onChangePassword: openChangePassword,
            logoutLabel: t('nav.logout'),
            onLogout: handleLogout,
          }}
          menuLabel={t('nav.open')}
          onMenuClick={() => setIsMobileNavOpen(true)}
          menuExpanded={isMobileNavOpen}
        />
        <div className="relative flex min-h-0 flex-1 flex-col">
          <main className="min-h-0 min-w-0 flex-1 overflow-auto">
            <MapAssistantAnchor.Provider value={showAssistant ? setMapAnchor : null}>
              <Outlet />
            </MapAssistantAnchor.Provider>
          </main>
          {showAssistant &&
            !isMobileNavOpen &&
            (mapAnchor ? (
              createPortal(assistantButton, mapAnchor)
            ) : (
              <div className="absolute right-4 bottom-4 z-10">{assistantButton}</div>
            ))}
          {showAssistant && user && (
            <ChatbotWindow
              key={user.id}
              open={assistantOpen && !isMobileNavOpen}
              anchor={mapAnchor}
              onClose={closeAssistant}
            />
          )}
        </div>
      </div>
      {isChangePasswordOpen && user && <ChangePasswordDialog onClose={closeChangePassword} />}
    </div>
  )
}
