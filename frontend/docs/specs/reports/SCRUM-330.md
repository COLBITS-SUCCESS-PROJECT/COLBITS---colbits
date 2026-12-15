---
feature: reports
story: SCRUM-330
title: Download PDF from Historical Analysis
status: IN_PROGRESS
owner: Sofia
last_updated: 2026-12-11
---

# SCRUM-330 — Download PDF from Historical Analysis

[Jira subtask](https://colbits-success.atlassian.net/browse/SCRUM-330) · [US26](https://colbits-success.atlassian.net/browse/SCRUM-124) · [Reports feature](./FEATURE.md)

## 1. User story

As a consultation user, I want to export the charts and indicators for my historical selection as a PDF, so I can share the period's results.

## 2. Acceptance criteria

| ID | Criterion | Test |
|---|---|---|
| AC1 · F-77 | The PDF shows the charts and indicators for the selected dates and network scope. | Chrome, rendered PDF and backend HTTP tests |
| AC2 · F-78 | The report shows who exported it, when, the period, applied filters, grouping window and coverage. | Rendered PDF and backend HTTP tests |
| AC3 · F-79, F-80 | Figures come from the server, are repeatable for a fixed dataset and are restricted to the user's scope. | Backend HTTP tests |
| AC4 | Report preview and downloads use the shared Historical Analysis selection. A filter change removes a stale preview. | Chrome and frontend integration tests |
| AC5 | Unexpected JSON and invalid PDF responses show a retryable error. | Frontend integration tests |

## 3. Design (Figma)

[Export cards](https://www.figma.com/design/Y3dCo4cmo545kRnYyE7w8b/COLBITS-Mockups-v3?node-id=7-1066) · [Traceability header](https://www.figma.com/design/Y3dCo4cmo545kRnYyE7w8b/COLBITS-Mockups-v3?node-id=7-1069) · [PDF preview](https://www.figma.com/design/Y3dCo4cmo545kRnYyE7w8b/COLBITS-Mockups-v3?node-id=7-1091)

## 4. Screens and states

Ready actions include download and preview. The active request shows progress. Invalid dates disable exports. Empty data is labeled within the PDF. Failed requests show an error and allow retry.

## 5. User flow

1. Choose a period and scope in Historical Analysis. Open Reports with the same filters, or export directly from Historical Analysis.
2. Prepare the preview or download the PDF. Reports can display the preview inline or open it in another tab.
3. After a download from Reports, the receipt shows the file details and offers the same bytes for download again.

## 6. Data and endpoints

The server generates the A4 PDF at `GET /faults/indicators/pdf`. The frontend sends inclusive Bogotá dates, the deepest selected scope and the active minimum-duration filter. Preview and download share the response MIME and PDF signature checks. `VITE_HISTORY_PDF_PATH` can override the default route. [Backend implementation](https://github.com/COLBITS-SUCCESS-PROJECT/COLBITS---colbits/pull/131)

## 7. Open questions

None. The coverage and fault-row definitions were confirmed by Colbits on 2026-12-15 ([DEC-EXP](../../../../docs/decisions/definiciones-reporte-exportacion.md)) and are no longer labeled provisional.

## 8. Acceptance test results

| Date | Criterion | Result | Evidence |
|---|---|---|---|
| 2026-12-11 | AC1, AC2 | PASS | Downloaded a one-substation, one-month PDF in Chrome using a consultation account and local PostgreSQL. Inspected both rendered pages. The report showed two faults as in Historical Analysis, charts and indicators, required metadata and the active filter. |
| 2026-12-11 | AC3 | PASS | PostgreSQL-backed HTTP tests verified stable figures for a fixed range, excluded faults from unauthorized circuits and covered restricted device scopes. |
| 2026-12-11 | AC4 | PASS | The same selection carried over from Historical Analysis to Reports. Verified inline preview, download receipt, identical repeat-download bytes and preview removal when changing the filter. |
| 2026-12-11 | AC5 | PASS | Frontend integration tests checked unexpected JSON and HTML mislabeled as PDF. |

120 frontend tests, 71 backend unit tests and 72 PostgreSQL-backed HTTP and integration tests passed.

## 9. Implementation notes

The PDF identifies which chart series use the duration filter, matching the server counting rules. XLSX headers are frozen and styled in navy, with bounded column widths and wrapped cell text. CSV retains its UTF-8 tabular format.
