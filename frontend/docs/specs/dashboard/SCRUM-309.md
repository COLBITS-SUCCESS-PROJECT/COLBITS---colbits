---
feature: dashboard
story: SCRUM-309
title: 'Open the node view and display the Falcon telemetry'
status: IN_REVIEW
owner: Monica
last_updated: 2026-11-29
---

# SCRUM-309 — Open the node view and display the Falcon telemetry

Feature: [FEATURE.md](./FEATURE.md)

## 1. User story
> As a **consultation user**, I want **to open a node from the map and see the telemetry history of its devices, continuous even if a device was replaced**, so that **I can diagnose the node**.

**Requirements** F-28 (history only in the node view, never on the map) and F-72 (time-series charts of the Falcon variables; fuse state and voltage presence in separate charts, each broken down by fuse set).

### How it works
- The node panel has tabs, as in the design: **Estado actual** (live status, the default) and **Series de tiempo** (this story). **Historial de alarmas** is another story. The map itself never shows charts (F-28).
- A device selector shows **Fusibles · Falcon** (default) and one chip per transformer (SMAC charts, [SCRUM-310](./SCRUM-310.md)).
- The Falcon view shows, for the selected period (24 h, 7 d default, 30 d):
  - **fuse state** and **voltage presence**, each with **one chart per fuse set** ("Estado del fusible · Conjunto A", "… · Conjunto B"). Inside a set chart every fuse has its own lane on a shared time axis, so the 0/1 lines of R, S and T never hide each other. A fuse without records shows "Sin registros" in its lane;
  - then internal temperature, supercapacitor level, solar panel and inclination, one chart each with **one line per fuse** and a legend ("A · R · FAL-00409").
- Every chart uses the whole period as its time axis, so the charts line up.
- The history follows the **fuse position** (`fuses.custom_id`), not the device. When the Falcon of a fuse is replaced (`hw_id` changes), the line stays continuous, a dashed vertical line marks the change and the list "Dispositivos reemplazados" says which fuse changed and which device replaced which.
- The design mockup still shows the older per-fuse selector; it must be updated to the per-set charts (decision 2026-11-29: F-72 requires the breakdown by fuse set).

## 2. Backend contract
Connected to the backend endpoint of SCRUM-307 (`backend/src/nodes/nodes.controller.ts`, `NodeTelemetryResponseDto`); the MSW mock (`mocks/handlers/nodes.handlers.ts`) returns the same shape:

`GET /nodes/:name/telemetry?from=<ISO>&to=<ISO>` → `{ node, from, to, units: { falcon, smac }, fuse_sets: [{ id, set_id, fuses: [{ id, phase, readings: [{ recorded_at, hw_id, fuse_state, is_voltage_present, internal_temperature, supercaps_per, solar_panel, angle_incl }] }] }], transformers: [{ id, vc, pw, pf, aligned }] }`

- The range is half-open `[from, to)` and at most 31 days (400 beyond it); the 30-day window fits.
- Same scope rule as `/nodes/:name/detail`: 404 for a node that does not exist or is outside the user scope (F-10).
- Readings come from `falcon_values` by `custom_id` (not `hw_id`), which keeps the series continuous across a replacement (F-75).
- `transformers` (SMAC) is drawn by [SCRUM-310](./SCRUM-310.md).

## 3. Acceptance criteria

| ID | Criterion | Test |
|---|---|---|
| AC1 | Given a node on the map, when its detail is open, then charts appear only in the Time series tab, never in the live status | `NodeDetailPanel.test.tsx` |
| AC2 | Given a node with fuse sets A and B, when the Time series tab opens, then fuse state and voltage presence are separate charts, each broken down into set A and set B with one lane per fuse | `NodeTimeSeries.test.tsx` |
| AC3 | Given the node view, then temperature, supercapacitor, solar panel and inclination have a chart with one line per fuse | `NodeTimeSeries.test.tsx` |
| AC4 | Given a fuse whose Falcon was replaced, then its history is one series and the replacement is listed | `NodeTimeSeries.test.tsx`, `model/nodeTelemetry.rules.test.ts` |
| AC5 | Given another period, then the history is requested again for it | `NodeTimeSeries.test.tsx` |
| AC6 | Given a node outside the scope or a failing service, then the view says so, with retry on failure | `NodeTimeSeries.test.tsx` |
