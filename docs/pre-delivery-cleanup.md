---
title: Pre-delivery cleanup — pending items, decisions and stale documentation
status: PLANNED            # PLANNED | IN_PROGRESS | DONE
owner: Monica
last_updated: 2026-12-14
---

# Pre-delivery cleanup

Inventory of what is still pending before the application is delivered, the decisions the team took on
2026-12-14 that close earlier open questions, and the code and documentation to correct.
Nothing here adds a feature: it removes leftovers, records decisions and brings the docs in line with the code.

## 1. Decisions recorded (2026-12-14)

| ID | Topic | Decision | Closes |
|---|---|---|---|
| D1 | Password of a new user | No email. A code is generated (in the browser, `generateTemporaryPassword`, Web Crypto), shown once to the administrator, who shares it with the user; the same on reset. Final design, **complete**. | SCRUM-250 Q3 and §6 "Still pending in the backend", users FEATURE out-of-scope note |
| D2 | Session expiry | The session ends after **15 minutes of inactivity**, by design (NF-06). No token refresh. | auth FEATURE Q2, SCRUM-145 Q1 |
| D3 | *Stale* map | **5 minutes** without a successful refresh (`STALE_AFTER_MS`) is final. | dashboard FEATURE Q3, SCRUM-111 out of scope |
| D4 | Energy level in the node detail | It **must** be compared with the low-energy threshold (F-45). See task B1. | SCRUM-116 Q4 |
| D5 | Overlapping nodes at the deepest zoom | Already fixed. | SCRUM-63 Q2 |
| D6 | Cluster color legend | Correct as it is. No legend entry. | SCRUM-305 Q1 |
| D7 | Hiding both map layers | Not allowed: one layer is always visible. | SCRUM-106 Q1 |
| D8 | Figma frames | Figma is no longer the reference; differences with Figma are not tracked. | SCRUM-113 Q2 (and any "update the frame" question) |
| D9 | Language switch | Final as it is. | SCRUM-158 Q1, Q2 |
| D10 | Chatbot | Finished for this delivery. | chatbot FEATURE Q1, Q2 |
| D11 | PDF export | Works; there is no flag to turn it on. | reports FEATURE Q2 |
| D12 | Atoms Divider, Stat, ProgressBar | Will not be built. | `TODO SCRUM-128` |
| D13 | Fault ordering | Correct. A fault with an unknown client count sorts as 0 clients: final, not provisional. | — |
| D14 | Low-energy and inactivity alarms in `GET /faults` | The **backend must** list them (`GET /faults`, `GET /faults/resolved`), so the frontend stops merging them. See task B2. | SCRUM-116 Q1 |
| D15 | Spoken name of an alarm card | Add the branch when the alarm has one, with no database change. **Done** (2026-12-14): `fault.cardLabelWithBranch`, `FaultListItem.tsx`. | SCRUM-108 Q2 (closed in the spec) |
| D16 | Search by a device that was installed on a node before | Left as it is: only current devices are searched. | SCRUM-112 Q3 |
| D17 | Email for passwords | Will **not** be implemented. Better if the backend generates the code (task B7). | — |

## 2. Still waiting for the client

| ID | Question | Blocks |
|---|---|---|
| W1 (answered 2026-12-15) | What one exported **row** is, and what **data coverage** (*cobertura*) measures in the reports | Answered: [DEC-EXP](decisions/definiciones-reporte-exportacion.md). Still open there: P-1, whether `created_at` of `fuses` / `trafos` is the registration date in Colbits and not a migration date |

## 3. Tasks

### A. When the client answers W1 — done 2026-12-15 (DEC-EXP C-1 to C-6)

| ID | Task | Files |
|---|---|---|
| A1 | Replace the provisional texts with the confirmed definitions; drop `provisional: true` from the types and the response, and "(provisional)" from the CSV / XLSX / PDF labels and the Swagger description | `backend/src/faults/report/history-report.service.ts` (L47-57, 72, 88, 161-163), `backend/src/faults/report/data-coverage.ts`, `backend/src/faults/report/report-columns.ts` (L127-128), `backend/src/faults/faults.controller.ts` (L67-79), their specs and `backend/test/history-exports.e2e-spec.ts`; frontend types if they read `provisional` |
| A2 | Update the open-questions sections | `frontend/docs/specs/reports/SCRUM-328.md` §7, `SCRUM-330.md` §7 |

### B. Code changes not blocked

| ID | Task | Files |
|---|---|---|
| B1 | **Node detail compares the energy level with the configured threshold** (D4). Today the transformer battery bar uses a hard-coded 30 % and the Falcon supercapacitor column is not compared at all. Proposal: `GET /nodes/:name/detail` sends `low_energy` and the threshold per fuse and per transformer (from `FALCON_LOW_ENERGY_PERCENT` / `SMAC_LOW_ENERGY_PERCENT`, as `GET /device/inactive` already does); the frontend marks the value below the threshold in both cards. | `backend/src/nodes/node-detail.service.ts`, `backend/src/nodes/dto/node-detail.dto.ts`; `frontend/src/features/dashboard/components/TransformerCard/TransformerCard.tsx` (L16-17), `FuseSetCard/FuseSetCard.tsx` (L131-133), node-detail DTO / mapper / tests |
| B2 | **Backend lists `LOW_ENERGY` and `DEVICE_INACTIVITY` in `GET /faults` and `GET /faults/resolved`** (D14), with level and threshold for low energy. Then remove the temporary frontend merge. | `backend/src/faults/active-faults.service.ts`; frontend: `features/dashboard/api/lowEnergyAlerts.*` (marked TEMPORARY) and the inactivity merge (`toInactivityAlarms`) |
| B3 | Remove the unused feature flags (D11). No code reads `FEATURES`; only its own test does. Delete `frontend/src/config/features.ts` and `features.test.ts`, and the flags section of `frontend/AGENT.md` (around L667). | as listed |
| B4 | Delete the `TODO SCRUM-128` line (D12) | `frontend/src/design-system/atoms/index.ts:18` |
| B5 | Rewrite the header comment of the code generator: it still says "TEMPORARY … remove once the backend emails a set-password link". It is the final design (D1) | `frontend/src/features/users/model/temporaryPassword.ts` L1-5 |
| B6 | Rename the test block "unknown client count (provisional: sorts as 0)" → "unknown client count sorts as 0" (D13) | `backend/src/faults/fault-ordering.spec.ts:111` |

| B7 | **The backend generates the user's code** (D17), instead of the browser. `POST /users` without `password`: the backend draws it with `crypto.randomBytes` (CSPRNG), stores only the bcrypt hash and answers the plain code **once**; same for a reset (`POST /users/:id/reset-password`, admin only). The frontend drops `temporaryPassword.ts` and shows the code it receives in `TemporaryPasswordDialog`. Gains: the plain code never travels from the browser to the API in a request body the admin built, the generation rule lives in one place, and another client cannot send a weak password. Optional: mark the account `must_change_password` and ask for a new one at first login. | backend `users.service.ts`, `users.controller.ts`, DTOs, tests; frontend `features/users/model/temporaryPassword.ts`, `hooks/useUserManagement.ts` (L112, L141), `api/users.mapper.ts` (L66-71), `api/users.api.ts` |
| B5 note | If B7 is done, B5 disappears with the file; otherwise rewrite its TEMPORARY comment | |

> If B1 or B2 do not fit before delivery, record them as known limitations in section 4 instead.

### C. Stale documentation

| ID | Document | Correction |
|---|---|---|
| C1 | `frontend/docs/specs/INDEX.md` | Set every finished feature and story to `DONE`; fill the `TBD` owners of `reports` and `chatbot` |
| C2 | Front matter `status:` / `owner:` of each spec | Same as C1, so INDEX and specs agree (`reports/FEATURE.md` and `chatbot/FEATURE.md` have `owner: TBD`) |
| C3 | `dashboard/SCRUM-114.md` Q1, out-of-scope row; `dashboard/SCRUM-116.md` Q2 | **Wrong today.** `resolvedFaults` builds resolved free-fall, solar-panel and overload alerts (`active-faults.service.ts` L342-348), and low-energy / inactivity reach *Resueltas* through the frontend merge. Close as answered |
| C4 | `dashboard/SCRUM-310.md` Q1 | The SMAC alignment fix (SCRUM-311, `backend/src/nodes/smac-alignment.ts`) is in `develop`. Close |
| C5 | `docs/decisions/client-clarifications-2026-11.md` §7.3 | 30 % thresholds: configured (`FALCON_LOW_ENERGY_PERCENT`, `SMAC_LOW_ENERGY_PERCENT`, in `.env.example` and both compose files). SMAC alignment: done (C4). `angle_incl`: shown as *Inclinación* in the node view's telemetry history (`NodeTimeSeries.tsx` L50), as TD-12 asks; the node-detail panel does not need it. Low-energy / inactivity alert types: pending B2 |
| C6 | `auth/FEATURE.md` Q2, `auth/SCRUM-145.md` Q1 | Close with D2 |
| C7 | `auth/SCRUM-144.md` Q3 | `/api/v1/nodes` → `/nodes` was settled by SCRUM-77 Q2. Close |
| C8 | `dashboard/FEATURE.md` Q3, Q4; `dashboard/SCRUM-111.md` | Q3 closed with D3. Q4 (shorter Spanish toolbar labels): mark as applied or drop |
| C9 | `dashboard/SCRUM-106.md` Q1, `SCRUM-63.md` Q2, `SCRUM-305.md` Q1, `SCRUM-113.md` Q2 | Close with D7, D5, D6, D8 |
| C10 | `dashboard/SCRUM-108.md` Q2, `SCRUM-109.md` Q3, `SCRUM-112.md` Q3 | Need a decision first (see §5) |
| C11 | `i18n/SCRUM-158.md` Q1, Q2; `chatbot/FEATURE.md` Q1, Q2 | Close with D9, D10 |
| C12 | `reports/FEATURE.md` Q2; `analysis/SCRUM-332.md` Q1 ("the PDF waits for SCRUM-329") | Close with D11; the PDF already states the minimum-duration filter |
| C13 | `users/SCRUM-250.md` Q3 and §6; `users/FEATURE.md` out of scope | Rewrite with D1: no email and no reset endpoint; the front generates the code and `TemporaryPasswordDialog` shows it once. Remove "Temporary", "Remove both once the backend emails…" and the "send password reset link" notice |
| C14 | Local branches `SCRUM-246-…`, `SCRUM-308-…`, `pr/118` | Their commits are already in `develop` (`git cherry` shows all `-`). Can be deleted (team's call) |

## 4. Known limitations to state at delivery

Fill in only with what is left after section 3. Candidates:
- B1 / B2 if not done.
- Zones, substations or circuits with no nodes do not appear in the user scope tree (built from `GET /nodes`).

## 5. Questions for the PO

P1 and P2 were answered on 2026-12-14 (D15, D16); only P3 is still open.

| ID | Question | Context |
|---|---|---|
| P1 (closed) | SCRUM-108 Q2 — screen readers announce each alarm card by `"{type} · {node}"`. A node with two fuse sets that both open gives two cards with the **same spoken name** ("Apertura de fusible · N-12"), so a blind user cannot tell them apart. Add the branch: "Apertura de fusible · N-12 · Ramal 2"? | `FaultListItem.tsx` L171, key `fault.cardLabel` |
| P2 (closed) | SCRUM-112 Q3 — the map search (F-34) finds a node by its name or by the id of a device **currently** installed on it. If a Falcon was replaced, searching the **old** device id finds nothing. Should it also find the node where that old device was? | `mapFilters.ts` L36-45 |
| P3 | SCRUM-109 Q3 — maximum fuse sets per node. The panel scrolls; tested with 5. Accept as is? | — |

## 6. Done when

- Sections 1 and 3 are applied and every row is ticked or moved to section 4.
- No spec has an `OPEN` question that is not in section 2 or 5.
- Backend and frontend tests pass.
