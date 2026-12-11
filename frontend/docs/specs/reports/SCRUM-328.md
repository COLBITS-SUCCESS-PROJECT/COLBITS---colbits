# SCRUM-328 — Export XLSX and CSV from historical analysis

Status: IN_PROGRESS. Owner: Sofia. Parent: US25 / SCRUM-123.

From Historical Analysis, export the current period and deepest selected network scope (F-76, F-78, F-80). The minimum-duration filter follows the selection. Action labels and errors are available in Spanish and English.

| Acceptance | Verification |
|---|---|
| Each download uses the active range, scope and duration-filter state | Simulated HTTP response and query assertions in `HistoryDownloads.integration.test.tsx` |
| Invalid dates and missing endpoint configuration disable the affected actions | Component verification |
| The XLSX and CSV contain matching records and the traceability header within the user's scope | Signed-in Chrome check against PostgreSQL. Both files contained the two faults displayed for the selected test circuit and day, including the requesting name, generation time, scope, period, grouping window, coverage and active duration filter. |

The adapter uses `/faults/indicators/xlsx` and `/faults/indicators/csv` from SCRUM-327. It sends inclusive Bogotá dates, the deepest selected scope, and `min_duration_filter=true` when enabled. `.env.example` lists both default paths and supports overrides.
