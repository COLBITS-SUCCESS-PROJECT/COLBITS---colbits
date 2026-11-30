---
feature: dashboard
story: SCRUM-309
title: 'Open the node view and display the Falcon telemetry'
status: IN_REVIEW
owner: Monica
last_updated: 2026-11-26
---

# SCRUM-309 — Open the node view and display the Falcon telemetry

Feature: [FEATURE.md](./FEATURE.md)

## 1. User story
> As a **consultation user**, I want **to open a node from the map and see the telemetry history of its devices, continuous even if a device was replaced**, so that **I can diagnose the node**.

**Requirements** F-28 (history only in the node view, never on the map) and F-72 (time-series charts of the Falcon variables; fuse state and voltage presence in separate charts, each broken down by fuse set).

### How it works
- The node panel has tabs, as in the design: **Estado actual** (live status, the default) and **Series de tiempo** (this story). **Historial de alarmas** is another story. The map itself never shows charts (F-28).
- The node view shows, for the selected period (24 h, 7 d default, 30 d): fuse state and voltage presence, each in its own chart per fuse set, then internal temperature, supercapacitor level, solar panel and inclination, one line per fuse.
- The history follows the **fuse position** (`fuses.custom_id`), not the device. When the Falcon of a fuse is replaced (`hw_id` changes), the line stays continuous, a dashed vertical line marks the change and the list "Dispositivos reemplazados" says which device replaced which.
- SMAC variables (second half of F-72) are **out of this story**.

## 2. Backend contract (PROVISIONAL)
The backend has no telemetry history endpoint yet. The frontend is built against this proposal and an MSW mock (`mocks/handlers/nodes.handlers.ts`):

`GET /nodes/:name/telemetry/falcon?from=<ISO>&to=<ISO>` → `{ node, from, to, fuse_sets: [{ id, set_id, fuses: [{ id, phase, points: [{ recorded_at, hw_id, fuse_state, is_voltage_present, internal_temperature, supercaps_per, solar_panel, angle_incl }] }] }] }`

Same scope rule as `/nodes/:name/detail`: 404 for a node that does not exist or is outside the user scope (F-10). Points come from `falcon_values` grouped by `custom_id` (not `hw_id`), which is what keeps the series continuous. Connecting it means removing the mock-only assumption and confirming the names.

## 3. Acceptance criteria

| ID | Criterion | Test |
|---|---|---|
| AC1 | Given a node on the map, when its detail is open, then charts appear only in the Time series tab, never in the live status | `NodeDetailPanel.test.tsx` |
| AC2 | Given a node with fuse sets A and B, when the Time series tab opens, then fuse state and voltage presence are two separate sections with one chart per set | `NodeTimeSeries.test.tsx` |
| AC3 | Given the node view, then temperature, supercapacitor, solar panel and inclination have a chart | `NodeTimeSeries.test.tsx` |
| AC4 | Given a fuse whose Falcon was replaced, then its history is one series and the replacement is listed | `NodeTimeSeries.test.tsx`, `model/nodeTelemetry.rules.test.ts` |
| AC5 | Given another period, then the history is requested again for it | `NodeTimeSeries.test.tsx` |
| AC6 | Given a node outside the scope or a failing service, then the view says so, with retry on failure | `NodeTimeSeries.test.tsx` |
