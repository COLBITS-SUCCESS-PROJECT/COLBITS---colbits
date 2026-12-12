---
feature: reports
title: Reports
status: IN_PROGRESS
owner: TBD
last_updated: 2026-12-11
---

# Feature: Reports

## 1. Purpose
Let users export fault data for a period and scope as XLSX, CSV or PDF, with a traceability header so every report can be audited.

## 2. Scope

### In scope
- Period and scope selection (reuses the selector from `analysis`)
- Export format cards: XLSX, CSV, PDF
- PDF report preview with traceability header
- "Report generated" confirmation dialog

### Out of scope
- On-screen charts and rankings (→ `analysis`)

## 3. Stories

| Story | Summary | Owner | Status |
|---|---|---|---|
| [SCRUM-328](./SCRUM-328.md) | XLSX and CSV downloads from the historical selection | Sofia | IN_PROGRESS |
| [SCRUM-330](./SCRUM-330.md) | PDF download from the historical selection | Sofia | IN_PROGRESS |

## 4. Design (Figma)
Base URL: `https://www.figma.com/design/Y3dCo4cmo545kRnYyE7w8b/COLBITS-Mockups-v3?node-id=<id>`

| Frame | node-id |
|---|---|
| Export Option Cards (XLSX · CSV · PDF) | `7-1066` |
| Report Traceability Header | `7-1069` |
| PDF Report Preview | `7-1091` |
| Report Generated Dialog | `39-799` |

## 5. Routes

| Route | Page component | Guard |
|---|---|---|
| `/analysis` | `HistoricalAnalysisPage` with `HistoryDownloads` (US25) | RequireAuth |
| `/reports` | `AnalysisRoutes` with report cards, selection details and PDF preview | RequireAuth |

The two routes share the period, network scope and minimum-duration filter during navigation.

## 6. Components

| Component | Layer | Location |
|---|---|---|
| `PeriodScopeSelector` | Organism | design-system (shared with `analysis`) |
| `ExportOptionCard`, `ReportHeader`, `PdfReportPreview`, `ReportGeneratedDialog` | Organism | feature |

## 7. API contract

See [SCRUM-328](./SCRUM-328.md#6-data-and-endpoints) for the XLSX and CSV endpoints. The PDF contract is tracked in [SCRUM-330](./SCRUM-330.md).

## 8. Open questions and decisions

| ID | Question | Owner | Answer | Date |
|---|---|---|---|---|
| Q1 | Where are XLSX and CSV files generated? | Backend team | The backend generates both formats. | 2026-12-11 |
| Q2 | `EXPORT_PDF` feature flag — which story enables it? | Paola (PO) | OPEN | — |
