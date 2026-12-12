---
feature: analysis
story: SCRUM-324
title: "[F-71] Transformer load and imbalance indicators in the aggregate history"
status: IN_REVIEW
owner: Paola
last_updated: 2026-12-10
---

# SCRUM-324 — Transformer load and imbalance indicators

Jira: <https://colbits-success.atlassian.net/browse/SCRUM-324> · Story US22 (SCRUM-120)
Feature: [FEATURE.md](./FEATURE.md)

## 1. User story
> As a **consultation user**, I want **transformer load and imbalance indicators**, so that **I can find overloaded or unbalanced transformers**.

## 2. Acceptance criteria
From `COLBITS_Requirements_Specification_v2.md` (F-71). Tests: `src/features/analysis/pages/HistoricalAnalysisPage.transformers.acceptance.test.tsx`.

| ID | Criterion (Given / When / Then) | Test type |
|---|---|---|
| AC1 | **Given** SMAC records with known load percentages and voltage- and current-imbalance factors, **when** the user views "Critical transformers", **then** each transformer shows its peak load, its highest voltage imbalance and its highest current imbalance as recorded, most critical first: the top five on the card, every transformer with readings when expanded (F-71). | Automated |
| AC2 | **Given** transformers with readings in the period, **when** the user views "Transformer load distribution", **then** each one counts in one band by its peak load (under 50 %, from 50 % to the overload threshold, above the overload threshold), and each band shows its count and share (F-71, CL-05). | Automated |
| AC3 | **Given** a value above its threshold (load above 90 %, voltage imbalance above 2 %, current imbalance above the configured value), **then** the table marks it with an icon and a text, not only with color. **Given** no current-imbalance threshold is configured (TD-10), **then** no current-imbalance value is marked and the card says that it has no threshold. | Automated |
| AC4 | **Given** a period and a scope element, **then** the transformer indicators cover the same days and the same deepest selected element as the charts, and the minimum-duration filter is not sent: it applies to faults, not to transformer readings (F-65). | Automated |
| AC5 | **Given** no transformer readings in the period and scope, **then** both cards say so. **Given** some transformers without readings, **then** they are left out of both cards and the distribution card says how many. | Automated |
| AC6 | **Given** the transformer service fails, **then** each card shows an error with Retry, and Retry asks again. | Automated |
| AC7 | **Given** the user switches to English, **then** both cards, their columns and their notes are in English. | Automated |

## 3. Design (Figma)

| Frame | Link |
|---|---|
| Chart Cards (Load distribution) | <https://www.figma.com/design/Y3dCo4cmo545kRnYyE7w8b/COLBITS-Mockups-v3?node-id=7-908> |
| Ranking Tables (Critical transformers) | <https://www.figma.com/design/Y3dCo4cmo545kRnYyE7w8b/COLBITS-Mockups-v3?node-id=7-1001> |

## 4. Screens and states
| State | What the user sees |
|---|---|
| Populated | Two cards after the fault indicators: the load distribution donut with its three bands, and the critical transformers table |
| Above a threshold | The value in red with an alert icon and the text "above the threshold" for screen readers |
| No current-imbalance threshold | Current-imbalance values unmarked; the thresholds note under the table ends with "current imbalance no threshold configured" |
| Transformers without readings | Left out of both cards; the distribution card says how many |
| Empty | "No transformer readings in this period and scope." |
| Error | Error text and Retry in each card |

## 6. Data and endpoints

GET /history/transformers (SCRUM-323). It takes the date and scope parameters of GET /history (`from` and `to` half-open with the Bogotá offset, `zone_id`, `substation_id`, `circuit_id`, `node`) and answers 400 to any other one, so the frontend builds its query with `historyQueryString` and never sends `min_duration_filter`, which only GET /history takes (SCRUM-331).

From the response the view uses:
- `thresholds`: `overload_percent` (SMAC_OVERLOAD_PERCENT, 90 by default, CL-05), `voltage_unbalance_percent` (2, TD-09) and `current_unbalance_percent` (null while TD-10 has no value).
- `transformers[]`: `id` (stable custom_id, F-75), `has_data`, and `load_percent`, `vuf_percent` and `cuf_percent`, each with `max` as stored (TD-08). The backend sorts them most critical first: highest peak load, then voltage imbalance, then current imbalance, transformers without data last.

`summary` and `series` are not shown yet.

## 7. Open questions

| ID | Question | Owner | Blocking | Answer |
|---|---|---|---|---|
| Q1 | Should a transformer's band come from its peak load or from its average load in the period? | Paola (PO) | No | Peak load, as in the "Peak load" column of the same frame: a transformer in the top band is one that went above the overload threshold. |
| Q2 | Current-imbalance threshold (TD-10) | Team | No | Open. Until it has a value, current imbalance is shown but never marked. |

## 8. Acceptance test results
| Date | Criterion | Result | Tested by | Action taken |
|---|---|---|---|---|
| 2026-12-10 | AC1–AC7 (automated, MSW) | PASS | Automated (local run, `pnpm test:coverage`) | — |
| 2026-12-10 | AC1–AC5 live: Chromium, MSW off, local NestJS + PostgreSQL with generated data (15 transformers, 3–10 Dec), develop bf4cd24, as admin and as the client user, at 1440 and 390 px | PASS | Manual, real API (local run) | Compared the five rows, the marks and the bands with GET /history/transformers. The expanded view lists the 15 transformers with readings; the client sees only its 2; the circuit filter sends `circuit_id`; the duration switch sends no new request. A START_OVERLOAD demo scenario (115 %) moved one transformer to the top band and marked it. |

## 9. Implementation notes
- Figma draws the bands at 50 % and 80 %. The top band starts at the overload threshold that the service returns (90 % by default, CL-05), as `docs/decisions/client-clarifications-2026-11.md` asks, so the card and the overload alert agree. The 50 % boundary stays from Figma (`LOAD_HIGH_FROM_PERCENT`).
- A transformer exactly at a threshold is not above it: the backend counts exceedances strictly above, and so do the bands and the marks.
- The cards do not change with the minimum-duration filter.
