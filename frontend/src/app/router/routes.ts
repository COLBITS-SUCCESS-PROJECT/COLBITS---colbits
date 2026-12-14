/** Typed route catalog — never write route strings directly, always import from here. */
export const ROUTES = {
  home: '/',
  login: '/login',
  dashboard: '/dashboard',
  analysis: '/analysis',
  devices: '/devices',
  device: (id: string) => `/devices/${id}`,
  alerts: '/alerts',
  reports: '/reports',
  settings: '/settings',
  users: '/users',
  /** The signed-in user changes their own password (F-05); every role. */
  changePassword: '/account/password',
} as const
