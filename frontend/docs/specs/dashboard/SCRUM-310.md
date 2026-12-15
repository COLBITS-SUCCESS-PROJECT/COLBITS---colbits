---
feature: dashboard
story: SCRUM-310
title: 'Display SMAC telemetry charts in the node view'
status: IN_PROGRESS
owner: Monica
last_updated: 2026-11-29
---

# SCRUM-310 — Display SMAC telemetry charts in the node view

Jira: <https://colbits-success.atlassian.net/browse/SCRUM-310>
Feature: [FEATURE.md](./FEATURE.md) · Story US23 (SCRUM-121) · Falcon half: [SCRUM-309](./SCRUM-309.md)

## 1. User story
> As a **consultation user**, I want **to see the SMAC telemetry history of the transformer of a node, continuous even if the SMAC was replaced**, so that **I can diagnose the node**.

**Requirements** F-72 (SMAC variables: per-phase voltages and currents, powers, power factor, load, imbalance), F-73 (vc, pw and pf records aligned within the tolerance, done by the backend), F-75 (history by `custom_id`).

### How it works
- In the **Series de tiempo** tab, the device selector has one chip per transformer, "SMA-00218 · ND04821A07-T1" (current SMAC · custom_id). Choosing it shows the SMAC charts of that transformer.
- Five charts over the selected period (24 h, 7 d default, 30 d), each with a legend:

| Chart | Lines | Unit |
|---|---|---|
| Tensiones por fase | Fase A, B, C (`va`, `vb`, `vc`) | V |
| Corrientes por fase | Fase A, B, C, Neutro (`ia`, `ib`, `ic`, `in_`) | A |
| Potencia activa / reactiva / aparente | Three-phase total of each kind | W, VAr, VA |
| Factor de potencia | Fase A, B, C | — |
| Carga y desbalance | Carga, desbalance de corriente, desbalance de tensión (`load_percent`, `cuf_percent`, `vuf_percent`) | % |

- The charts draw the backend `aligned` series: the three SMAC tables arrive on separate uplinks and the backend joins them within `SMAC_ALIGNMENT_TOLERANCE_SECONDS` (initial value 2 min, CL-22). The frontend does not align anything itself.
- A power total is the sum of the three phases; if a phase is missing at that time the total is left empty instead of drawing a partial value. `phase_c_apparent_power` comes from the pf table, as in the schema.
- Units are **V** and **A**, as the backend declares in `units.smac`. The mockup shows kV and will be updated.
- The series follows the transformer `custom_id`. When the SMAC is replaced, the lines stay continuous, a dashed vertical line marks the change and "Dispositivos reemplazados" lists it.

## 2. Acceptance criteria

| ID | Criterion (Given / When / Then) | Test type | Test |
|---|---|---|---|
| AC1 | **Given** a node with one SMAC, **when** the user chooses its chip in Series de tiempo, **then** the five SMAC charts appear with their lines and units (V, A, W/VAr/VA, %) | Automated | `NodeTimeSeries.test.tsx` |
| AC2 | **Given** SMAC tables recorded 20 s apart, **when** the history loads, **then** each chart point combines the vc, pw and pf values of the aligned series | Automated | `api/nodeTelemetry.mapper.test.ts`, `model/nodeTelemetry.rules.test.ts` |
| AC3 | **Given** a transformer whose SMAC was replaced in the window (F-75), **then** its history is one series and the replacement is listed | Automated | `NodeTimeSeries.test.tsx`, `model/nodeTelemetry.rules.test.ts` |
| AC4 | **Given** a transformer without SMAC records in the period, **then** the view says so and draws no chart | Automated | `NodeTimeSeries.test.tsx` |
| AC5 | **Given** a power reading with a missing phase, **then** that total is not drawn | Automated | `model/nodeTelemetry.rules.test.ts` |

## 3. Design (Figma)

| Frame / component | Link |
|---|---|
| Node view · Time series · SMAC | Pending update: the current frame shows kV and one power-factor line |

## 4. Screens and states

| State | What the user sees |
|---|---|
| Loading | Chart skeletons (shared with the Falcon view) |
| Populated | Five SMAC charts with legend |
| Empty | "Este transformador no tiene registros SMAC en este periodo." |
| Error | Shared with the Falcon view: message and retry; 404 → "Este nodo no está disponible." |

## 5. Data and endpoints
Same request as SCRUM-309: `GET /nodes/:name/telemetry?from&to`. This story reads `transformers: [{ id, vc, pw, pf, aligned }]` and charts `aligned`.

## 6. Open questions

| ID | Question | Owner | Blocking | Answer |
|---|---|---|---|---|
| Q1 | The backend fix that aligns each SMAC on its own after a replacement (SCRUM-311, `smac-alignment.ts`) is on `SCRUM-308-smac-telemetry-alignment` but not in `develop`. Without it, a point near the swap can mix readings of the old and new SMAC. | Backend | Yes, for the US23 integration test | OPEN |

## 7. Acceptance test results

| Date | Criterion | Result | Tested by | Action taken |
|---|---|---|---|---|
| 2026-11-29 | AC1–AC5 (automated, MSW mock) | PASS | Monica | — |

## 8. Implementation notes
- `TelemetryChart` takes several lines (`lines`) and shows an HTML legend when there is more than one; `BinaryLanesChart` is the per-set chart of the Falcon view.
- Every chart uses the whole period as its x domain, so Falcon and SMAC charts line up.
