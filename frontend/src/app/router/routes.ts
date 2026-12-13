/** Typed route catalog — never write route strings directly, always import from here. */
export const ROUTES = {
  home: '/',
  login: '/login',
  /** Public page the password reset email links to (F-05); backend RESET_PAGE_PATH. */
  resetPassword: '/reset-password',
  dashboard: '/dashboard',
  analysis: '/analysis',
  devices: '/devices',
  device: (id: string) => `/devices/${id}`,
  alerts: '/alerts',
  reports: '/reports',
  settings: '/settings',
  users: '/users',
} as const
