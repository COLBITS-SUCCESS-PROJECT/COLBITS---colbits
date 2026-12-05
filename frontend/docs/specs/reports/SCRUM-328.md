# SCRUM-328 — Export XLSX and CSV from historical analysis

Status: IN_PROGRESS. Owner: Sofia. Parent: US25 / SCRUM-123.

From Historical Analysis, export the current period and deepest selected network scope (F-76, F-78, F-80). The minimum-duration filter follows the selection. Action labels and errors are available in Spanish and English.

| Acceptance | Verification |
|---|---|
| Each download uses the active range, scope and duration-filter state | Simulated HTTP response and query assertions in `HistoryDownloads.integration.test.tsx` |
| Invalid dates and missing endpoint configuration disable the affected actions | Component verification |
| The generated XLSX and CSV contain matching records and required metadata within the user's scope | Pending backend SCRUM-327 and a signed-in download |

The provisional adapter uses the history indicators query shape and API-relative paths configured in `.env.example`. Confirm date boundaries, scope keys and media types with SCRUM-327 before enabling the endpoints.
