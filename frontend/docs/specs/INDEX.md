# Specs index

Every feature and story of the frontend with its current status.
**Update this file in the same PR that changes a spec's status.** How specs work: [README.md](./README.md).

Status values: `PLANNED` · `IN_PROGRESS` · `IN_REVIEW` · `DONE`

## Features

| Feature | Sidebar entry / route | Spec | Status | Owner |
|---|---|---|---|---|
| `auth` | `/login` | [FEATURE.md](./auth/FEATURE.md) | IN_PROGRESS | Paola |
| `dashboard` | Live Monitoring · `/dashboard` | [FEATURE.md](./dashboard/FEATURE.md) | IN_PROGRESS | Sofia |
| `analysis` | Historical Analysis · `/analysis` | [FEATURE.md](./analysis/FEATURE.md) | IN_PROGRESS | Sofia |
| `reports` | Historical exports · `/analysis` · Reports · `/reports` | [FEATURE.md](./reports/FEATURE.md) | IN_PROGRESS | TBD |
| `users` | User Management · `/users` (admin) | [FEATURE.md](./users/FEATURE.md) | IN_PROGRESS | Monica |
| `chatbot` | Floating assistant (every page) | [FEATURE.md](./chatbot/FEATURE.md) | IN_PROGRESS | Sofi |

## Stories

| Story | Feature | Summary | Spec | Status | Owner |
|---|---|---|---|---|---|
| SCRUM-61 | `auth` | [F-01] Log in with username and password; protect every page behind login | [SCRUM-61.md](./auth/SCRUM-61.md) | IN_REVIEW | Paola |
| SCRUM-144 | `auth` | [F-01] Login connected to the real API; token and role stored | [SCRUM-144.md](./auth/SCRUM-144.md) | DONE | Sofia |
| SCRUM-145 | `auth` | [F-02] Token on every request; back to login on 401 | [SCRUM-145.md](./auth/SCRUM-145.md) | DONE | Sofia |
| SCRUM-146 | `auth` | [F-11] Logout: invalidate the token, clear data, return to login | [SCRUM-146.md](./auth/SCRUM-146.md) | DONE | Sofia |
| SCRUM-215 | shared (`shell`) | Collapsible sidebar; map attribution without the "Leaflet" link | [SCRUM-215.md](./shell/SCRUM-215.md) | IN_REVIEW | Sofia |
| SCRUM-158 | shared (`i18n`) | Language switch: Spanish ⇄ English on every page | [SCRUM-158.md](./i18n/SCRUM-158.md) | DONE | Sofia |
| SCRUM-128 | `dashboard` | Base Live Monitoring screen (M1) with sample data | [FEATURE.md](./dashboard/FEATURE.md) | DONE | Sofia |
| SCRUM-77 | `dashboard` | [F-12] Node markers on map at recorded coordinates (US4) | [SCRUM-77.md](./dashboard/SCRUM-77.md) | DONE | Sofia |
| SCRUM-65 | `dashboard` | US6 · Fuse layer node colors (F-15 to F-18) | [SCRUM-65.md](./dashboard/SCRUM-65.md) | DONE | Sofia |
| SCRUM-106 | `dashboard` | US8 · Layer toggles and dual-state nodes (F-14, F-24) | [SCRUM-106.md](./dashboard/SCRUM-106.md) | IN_REVIEW | Sofia |
| SCRUM-109 | `dashboard` | US11 · Node detail with fuse sets (F-27, F-29) | [SCRUM-109.md](./dashboard/SCRUM-109.md) | IN_REVIEW | Sofia |
| SCRUM-63 | `dashboard` | [F-13] Group overlapping node markers into one cluster (US4) | [SCRUM-63.md](./dashboard/SCRUM-63.md) | IN_REVIEW | Paola |
| SCRUM-305 | `dashboard` | Cluster color: the most severe state of its nodes (Colbits, 2026-11-20) | [SCRUM-305.md](./dashboard/SCRUM-305.md) | IN_REVIEW | Paola |
| SCRUM-309 | `dashboard` | [F-28, F-72] Node view: Falcon telemetry history, state and voltage per fuse set (US23) | [SCRUM-309.md](./dashboard/SCRUM-309.md) | IN_REVIEW | Monica |
| SCRUM-310 | `dashboard` | [F-72] Node view: SMAC telemetry charts of the transformer (US23) | [SCRUM-310.md](./dashboard/SCRUM-310.md) | IN_PROGRESS | Monica |
| SCRUM-115 | `dashboard` | US17 · Inactive devices tab from `GET /device/inactive` (F-40, F-41); inactivity alarm in Active / Resolved from its periods (F-38, F-39) | [SCRUM-115.md](./dashboard/SCRUM-115.md) | IN_PROGRESS | Monica |
| SCRUM-110 | `dashboard` | US12 · Live node state updates: the map refreshes every 15 s (F-30, NF-01) | [SCRUM-110.md](./dashboard/SCRUM-110.md) | IN_REVIEW | Paola |
| SCRUM-108 | `dashboard` | US10 · Active fault list from `GET /faults` (F-51, F-55) | [SCRUM-108.md](./dashboard/SCRUM-108.md) | IN_REVIEW | Paola |
| SCRUM-111 | `dashboard` | US13 · Time of the last successful map refresh (F-32) and stale map warning (F-31) | [SCRUM-111.md](./dashboard/SCRUM-111.md) | IN_REVIEW | Paola |
| SCRUM-112 | `dashboard` | US14 · Map filter by zone / substation / circuit and node or device search (F-33, F-34) | [SCRUM-112.md](./dashboard/SCRUM-112.md) | IN_REVIEW | Sofia |
| SCRUM-113 | `dashboard` | US15 · Panel follows the map filter (F-56), fault ordering (F-57) and node counters (F-58) | [SCRUM-113.md](./dashboard/SCRUM-113.md) | IN_PROGRESS | Paola |
| SCRUM-114 | `dashboard` | US16 · Active and resolved alarms: resolved list from `GET /faults/resolved` (last hour / last day, newest first) and alarm duration (F-59 to F-63) | [SCRUM-114.md](./dashboard/SCRUM-114.md) | IN_REVIEW | Paola |
| SCRUM-116 | `dashboard` | US18 · Device alerts in the Active tab: free fall, solar panel, overload from `GET /faults` (F-47); low energy from `GET /device/low-energy`, temporary (F-44, F-45) | [SCRUM-116.md](./dashboard/SCRUM-116.md) | IN_PROGRESS | Monica |
| SCRUM-218 | `dashboard` | US31 · Demo scenario panel in the node detail, administrator in demo mode only (F-100, NF-01, NF-03) | [SCRUM-218.md](./dashboard/SCRUM-218.md) | DONE | Paola |
| SCRUM-250 | `users` | [F-05] User list, deactivate action and create / edit drawer with scope (views only) | [SCRUM-250.md](./users/SCRUM-250.md) | IN_PROGRESS | Monica |
| SCRUM-288 | `analysis` | [F-64, F-65] Date presets, custom range and scope filter | [SCRUM-288.md](./analysis/SCRUM-288.md) | IN_REVIEW | Sofia |
| SCRUM-289 | `analysis` | [F-66, F-67] Fault trend and phase distribution charts | [SCRUM-289.md](./analysis/SCRUM-289.md) | IN_REVIEW | Sofia |
| SCRUM-290 | `analysis` | [F-68, F-69, F-70] Indicators panel: counts, durations and rankings | [SCRUM-290.md](./analysis/SCRUM-290.md) | IN_REVIEW | Paola |
| SCRUM-324 | `analysis` | [F-71] Transformer load distribution and critical transformers | [SCRUM-324.md](./analysis/SCRUM-324.md) | IN_REVIEW | Paola |
| SCRUM-332 | `analysis` | [F-54, NF-10] Minimum-duration filter in the fault history charts | [SCRUM-332.md](./analysis/SCRUM-332.md) | IN_REVIEW | Paola |
| SCRUM-328 | `reports` | US25 · XLSX and CSV downloads from Historical Analysis (F-76, F-78–F-80) | [SCRUM-328.md](./reports/SCRUM-328.md) | IN_PROGRESS | Sofia |
| SCRUM-330 | `reports` | US26 · Historical PDF preview and download (F-77–F-80) | [SCRUM-330.md](./reports/SCRUM-330.md) | IN_PROGRESS | Sofia |

## Shared foundation (no feature spec)

Design system and app shell work, tracked in Jira under SCRUM-128.

| Work                                                                                                                                                                                              | PR  | Status |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --- | ------ |
| Design tokens aligned with Figma + 12 base atoms                                                                                                                                                  | #4  | DONE   |
| `Logo`, `NavItem`, `NavSidebar`, `AppShell`                                                                                                                                                       | #6  | DONE   |
| Docker dev container                                                                                                                                                                              | #5  | DONE   |
| Atoms `ToggleChip`, `Tooltip`; molecules `Select`, `SearchField`, `Tabs`, `LegendItem`, `RefreshTimestamp`, `CounterCard`, `DataField`, `UserSummary`; organism `TopBar`; `AppShell` with top bar | #9  | DONE   |
| CI fixes (typecheck, lint, Vitest 3)                                                                                                                                                              | #3  | DONE   |
