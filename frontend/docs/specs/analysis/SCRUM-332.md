---
feature: analysis
story: SCRUM-332
title: "[F-54, NF-10] Minimum-duration filter in the fault history charts"
status: IN_REVIEW
owner: Paola
last_updated: 2026-12-11
---

# SCRUM-332 — Minimum-duration filter in the fault history charts

Jira: <https://colbits-success.atlassian.net/browse/SCRUM-332> · Story US28 (SCRUM-126)
Feature: [FEATURE.md](./FEATURE.md)

## 1. User story
> As a **consultation user**, I want **momentary openings counted and an optional minimum-duration filter that is declared when active**, so that **short blips never change the numbers without me knowing**.

## 2. Acceptance criteria
From `COLBITS_Requirements_Specification_v2.md` (F-52, F-53, F-54, NF-10). Tests: `src/features/analysis/pages/HistoricalAnalysisPage.durationFilter.acceptance.test.tsx`.

| ID | Criterion (Given / When / Then) | Test type |
|---|---|---|
| AC1 | **Given** the minimum-duration filter on, **when** the fault trend and the phase distribution load, **then** they count only the fuse faults longer than the threshold, voltage alarms keep their count, and both cards say that the filter is applied (F-53, F-54). | Automated |
| AC2 | **Given** the filter off, the default, **then** both charts count every fuse fault, momentary openings included, and say nothing about the filter. Switching it off again restores the full counts (F-52). | Automated |
| AC3 | **Given** a threshold configured on the server, **then** the cards show that threshold, never a fixed one (NF-10). | Automated |
| AC4 | **Given** the filter on, **when** the user downloads XLSX, CSV or PDF, **then** each file states that the filter is active (F-54). | Pending: SCRUM-328, SCRUM-329 and SCRUM-330 |
| AC5 | **Given** the user switches to English, **then** the filter texts of both cards are in English. | Automated |

## 3. Design (Figma)
No new frame: the filter switch is the one of SCRUM-290 (frame 7-789), and the cards add the same note as the indicator cards.

## 4. Screens and states
| State | What the user sees |
|---|---|
| Filter off | The charts as in SCRUM-289 |
| Filter on | Trend subtitle followed by "· solo aperturas de más de 1 min"; phase subtitle followed by "· solo fallas de más de 1 min" |
| Filter on, no long fault | The phase card says "No hay fallas de más de 1 min en este periodo y alcance." |

## 6. Data and endpoints

GET /history accepts `min_duration_filter=true` since SCRUM-331 (#127). With it, `series[].fuse_faults`, `totals.fuse_faults` and `phase_distribution` count only fuse faults strictly longer than the threshold (FAULT_MIN_DURATION_MINUTES, 1 min by default); voltage alarms are never filtered. The response says what was applied in `minimum_duration_filter` (`active`, `threshold_minutes`, `threshold_seconds`), and the cards take their texts from it.

The parameter is sent only while the switch is on, because off is the backend default. GET /history/transformers still rejects it (SCRUM-324): the filter is about faults, not transformer readings.

## 7. Open questions

| ID | Question | Owner | Blocking | Answer |
|---|---|---|---|---|
| Q1 | Who adds the filter to the XLSX, CSV and PDF downloads? | Sofia | No | The download controls of SCRUM-328 and SCRUM-330 already send `min_duration_filter`, and the CSV and XLSX of SCRUM-327 state it in their header. The PDF waits for SCRUM-329. |

## 8. Acceptance test results
| Date | Criterion | Result | Tested by | Action taken |
|---|---|---|---|---|
| 2026-12-11 | AC1–AC3, AC5 (automated, MSW) | PASS | Automated (local run, `pnpm test:coverage`) | — |
| 2026-12-11 | AC1–AC3 live: Chromium, MSW off, local NestJS + PostgreSQL with generated data, develop b299d08 with SCRUM-324, as admin and as the client user | PASS | Manual, real API (local run) | Demo scenarios made a 10 s single-phase opening, an 80 s two-phase opening and a 10 s voltage cut on 11 Dec. Filter off: 2 openings, 1 voltage absence, 1 single-phase and 1 two-phase fault. Filter on: 1 opening, 1 voltage absence, only the two-phase fault, and both cards say "más de 1 min". Same numbers as GET /history with and without `min_duration_filter`. Turning the filter off restored the counts. GET /history/transformers was not called again. With FAULT_MIN_DURATION_MINUTES=2 on the server, the cards said "más de 2 min", the trend showed 0 openings and 1 voltage absence, and the phase card showed its empty text. |
| — | AC4 | NOT RUN | — | Waits for SCRUM-328, SCRUM-329 and SCRUM-330. |

## 9. Implementation notes
- The trend card says "aperturas" rather than "fallas", because its voltage alarms are not filtered.
- `useMinDurationTexts` builds the note and the empty text for the indicator cards (SCRUM-290) and for these two cards, so all six say the same thing.
