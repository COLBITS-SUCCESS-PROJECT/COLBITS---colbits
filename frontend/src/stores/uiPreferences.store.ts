/** UI preferences persisted in localStorage. */
import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { DEFAULT_LANGUAGE, type Language } from '@/config/languages'

type Theme = 'light' | 'dark' | 'system'

interface UiPreferencesState {
  theme: Theme
  language: Language
  sidebarCollapsed: boolean
  /** Desktop width of the expanded sidebar, dragged by the user; unset = the design width. */
  sidebarWidth?: number
  setTheme: (theme: Theme) => void
  setLanguage: (language: Language) => void
  setSidebarCollapsed: (collapsed: boolean) => void
  setSidebarWidth: (width: number) => void
}

export const useUiPreferencesStore = create<UiPreferencesState>()(
  persist(
    (set) => ({
      theme: 'system',
      language: DEFAULT_LANGUAGE,
      sidebarCollapsed: false,
      setTheme: (theme) => set({ theme }),
      setLanguage: (language) => set({ language }),
      setSidebarCollapsed: (collapsed) => set({ sidebarCollapsed: collapsed }),
      setSidebarWidth: (width) => set({ sidebarWidth: width }),
    }),
    { name: 'colbits-ui-prefs' }
  )
)
