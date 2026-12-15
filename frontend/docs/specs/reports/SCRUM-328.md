---
feature: reports
story: SCRUM-328
title: Export XLSX and CSV from Historical Analysis
status: IN_PROGRESS
owner: Sofia
last_updated: 2026-12-11
---

# SCRUM-328 — Export XLSX and CSV from Historical Analysis

[Jira subtask](https://colbits-success.atlassian.net/browse/SCRUM-328) · [US25](https://colbits-success.atlassian.net/browse/SCRUM-123) · [Reports feature](./FEATURE.md)

## 1. User story

As a consultation user, I want to export my current Historical Analysis selection to XLSX or CSV with a traceability header, so I can work with the data outside the platform.

## 2. Acceptance criteria

| ID | Criterion | Test type | Evidence |
|---|---|---|---|
| AC1 · F-76 | Given a valid range and scope, when the user selects XLSX or CSV, the file contains faults matching the active filters and the view retains the selection. | Automated and browser | Frontend download test and signed-in Chrome |
| AC2 · F-78 | Given an authenticated user exporting filtered history, both headers show the requesting user, generation time, range, applied filters, grouping window and coverage. The duration threshold appears when active. | Automated and browser | Backend export test and signed-in Chrome |
| AC3 · F-79 | Given a fixed historical dataset, repeated exports with the same filters contain the same server-calculated indicators. | Automated | Backend export test |
| AC4 · F-80 | Given a consultation user, exported rows and aggregates are limited to the user's authorized network scope. | Automated and browser | Backend scope checks and signed-in Chrome |
| AC5 | Given an invalid range or missing endpoint, the affected actions are disabled. If the response is invalid, the view shows an error and allows retry. | Automated | Frontend download test |

## 3. Design (Figma)

[Period & Scope Selector](https://www.figma.com/design/Y3dCo4cmo545kRnYyE7w8b/COLBITS-Mockups-v3?node-id=7-789) · [Report Traceability Header](https://www.figma.com/design/Y3dCo4cmo545kRnYyE7w8b/COLBITS-Mockups-v3?node-id=7-1069)

US25 places download buttons below the shared selector in `/analysis`.

## 4. Screens and states

| State | Behavior |
|---|---|
| Ready | XLSX and CSV are enabled for a valid range and configured endpoints. |
| Downloading | The active button shows progress and the download actions are disabled until the request completes. |
| Empty result | A valid selection with no matching faults can still export the header and an empty fault table. |
| Unavailable | Invalid dates or an absent format endpoint disable the affected actions. |
| Error | The view shows a localized error and re-enables retry. |

## 5. User flow

1. Sign in and open Historical Analysis. Choose dates and network scope, and optionally enable the minimum-duration filter.
2. Select XLSX or CSV. The browser saves the returned file and keeps the current selection.

## 6. Data and endpoints

| Method | Path | Response |
|---|---|---|
| GET | `/faults/indicators/xlsx` | XLSX attachment |
| GET | `/faults/indicators/csv` | UTF-8 CSV attachment |

Both authenticated routes use inclusive Bogotá dates, the deepest selected scope and `min_duration_filter=true` when enabled. The [backend contract](https://github.com/COLBITS-SUCCESS-PROJECT/COLBITS---colbits/pull/126) documents the paths and binary responses in OpenAPI. `.env.example` lists the default paths and accepts overrides.

## 7. Open questions

None. The coverage and fault-row definitions were confirmed by Colbits on 2026-12-15 ([DEC-EXP](../../../../docs/decisions/definiciones-reporte-exportacion.md)): coverage is given separately for Falcon and SMAC, rows include faults that started before the period with a "started before the period" column, and an open fault is measured up to the generation time. The report prints both definitions next to the figures.

## 8. Acceptance test results

| Date | Criterion | Result | Evidence |
|---|---|---|---|
| 2026-12-11 | AC1 | PASS | In Chrome, both files contained the two faults displayed for the selected circuit and day. The dates, circuit and duration toggle stayed selected. |
| 2026-12-11 | AC2 | PASS | Both files contained the requesting name, generation time, dates, circuit, grouping window, coverage and active duration filter. |
| 2026-12-11 | AC3 | PASS | Backend repeat-export tests compared CSV and XLSX output for a fixed past period, allowing the generation timestamp to vary. |
| 2026-12-11 | AC4 | PASS | The Chrome exports excluded the fault from the other test circuit. Backend tests also checked restricted scope and rejection of unauthorized filters. |
| 2026-12-11 | AC5 | PASS | Frontend tests checked disabled actions and retry after an unexpected JSON response. |

108 frontend tests and 44 backend tests passed. Chrome used a consultation account and local PostgreSQL test data. Test sources include `HistoryDownloads.integration.test.tsx` and `history-exports.e2e-spec.ts`.

## 9. Implementation notes

The controls reuse the design-system Button and share the history selection. Invalid or empty file responses surface the same retryable download error. PDF work is tracked in [SCRUM-330](./SCRUM-330.md).
