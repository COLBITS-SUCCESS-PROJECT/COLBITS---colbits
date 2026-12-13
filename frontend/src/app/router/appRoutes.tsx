/**
 * Route tree: every page inside AppShell needs a session (RequireAuth); /login is only for visitors
 * without one; /reset-password is open to everyone, signed in or not.
 */
import { Navigate, type RouteObject } from 'react-router-dom'
import { ROUTES } from './routes'
import { RequireAuth } from './guards/RequireAuth'
import { RedirectIfAuthenticated } from './guards/RedirectIfAuthenticated'
import { RequireRole } from './guards/RequireRole'

export const appRoutes: RouteObject[] = [
  {
    path: ROUTES.home,
    element: <Navigate to={ROUTES.dashboard} replace />,
  },
  {
    element: <RequireAuth />,
    children: [
      {
        lazy: () => import('@/layouts/AppShell').then((m) => ({ Component: m.AppShell })),
        children: [
          {
            path: `${ROUTES.dashboard}/*`,
            lazy: () =>
              import('@/features/dashboard').then((m) => ({ Component: m.DashboardRoutes })),
          },
          {
            lazy: () =>
              import('@/features/analysis').then((m) => ({ Component: m.AnalysisRoutes })),
            children: [
              { path: ROUTES.analysis + '/*', element: <></> },
              { path: ROUTES.reports + '/*', element: <></> },
            ],
          },
          // User management is for the Colbits administrator only (F-05, US19 — Sprint 5).
          {
            element: <RequireRole roles={['ADMIN']} />,
            children: [
              {
                path: `${ROUTES.users}/*`,
                lazy: () => import('@/features/users').then((m) => ({ Component: m.UsersRoutes })),
              },
            ],
          },
        ],
      },
    ],
  },
  {
    element: <RedirectIfAuthenticated />,
    children: [
      {
        lazy: () => import('@/layouts/AuthLayout').then((m) => ({ Component: m.AuthLayout })),
        children: [
          {
            path: ROUTES.login,
            lazy: () => import('@/features/auth').then((m) => ({ Component: m.AuthRoutes })),
          },
        ],
      },
    ],
  },
  // The password reset link (F-05) works whether or not this browser has a session.
  {
    lazy: () => import('@/layouts/AuthLayout').then((m) => ({ Component: m.AuthLayout })),
    children: [
      {
        path: ROUTES.resetPassword,
        lazy: () => import('@/features/auth').then((m) => ({ Component: m.ResetPasswordPage })),
      },
    ],
  },
  {
    path: '*',
    lazy: () => import('@/layouts/NotFoundPage').then((m) => ({ Component: m.NotFoundPage })),
  },
]
