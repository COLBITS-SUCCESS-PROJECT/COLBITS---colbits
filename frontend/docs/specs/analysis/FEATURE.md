---
feature: analysis
title: Historical Analysis
status: IN_PROGRESS
owner: Sofia
last_updated: 2026-12-11
---

# Feature: Historical Analysis

## 1. Purpose
Let operators and managers study fault history over a period and a network scope — trends, phase distribution, faults by substation and circuit, load distribution and rankings — to find recurring problems.

## 2. Scope

### In scope
- Period selector: quick ranges and custom range
- Hierarchical scope filter (zone › substation › circuit › node)
- Chart cards: fault trend, phase distribution, faults by substation, faults by circuit, load distribution
- Ranking tables: top failed nodes, longest faults, critical transformers

### Out of scope
- Live state of the network (→ `dashboard`)
- Exporting files (→ `reports`)

## 3. Stories

| Story | Summary | Owner | Status |
|---|---|---|---|
| [SCRUM-288](./SCRUM-288.md) | [F-64, F-65] Date presets, custom range, scope filter | Sofia | IN_REVIEW |
| [SCRUM-289](./SCRUM-289.md) | [F-66, F-67] Fault trend and phase distribution charts | Sofia | IN_REVIEW |
| [SCRUM-290](./SCRUM-290.md) | [F-68, F-69, F-70] Indicators panel: counts, durations and rankings | Paola | IN_REVIEW |
| [SCRUM-324](./SCRUM-324.md) | [F-71] Transformer load distribution and critical transformers | Paola | IN_REVIEW |
| [SCRUM-332](./SCRUM-332.md) | [F-54, NF-10] Minimum-duration filter in the fault history charts | Paola | IN_REVIEW |

## 4. Design (Figma)
Base URL: `https://www.figma.com/design/Y3dCo4cmo545kRnYyE7w8b/COLBITS-Mockups-v3?node-id=<id>`

| Frame | node-id |
|---|---|
| Period & Scope Selector | `7-789` |
| Chart Cards | `7-930` |
| Ranking Tables | `7-1035` |
| Range Chip (molecule) | `3-319` |
| Scope Tag / Scope Tree Row (molecules) | `119-918` / `119-6278` |

## 5. Routes

| Route | Page component | Guard |
|---|---|---|
| `/analysis` | `HistoricalAnalysisPage` | RequireAuth |

## 6. Components

| Component | Layer | Location |
|---|---|---|
| `RangeChip`, `ScopeTag`, `ScopeTreeRow` | Molecule | design-system (also used by `reports`) |
| `PeriodScopeSelector` | Organism | design-system (also used by `reports`) |
| `PeriodScopeSelector` (with `PeriodSelector`, `ScopeFilterBar`) | Organism | feature — moves to design-system when `reports` needs it |
| `ChartCard`, `FaultTrendChart`, `PhaseDistributionChart` | Organism | feature |
| `IndicatorsPanel` (with `FaultCountList`, `RankingTable`, `DurationSummary`) | Organism | feature |
| `TransformerIndicatorsPanel` (with `LoadDistributionChart`, `RankingTable`) | Organism | feature |

Charts use **Recharts** only (`AGENT.md §1`).

## 7. API contract

SCRUM-283 provides authenticated GET /history for F-64–F-66. See SCRUM-288 for date and scope semantics. GET /nodes populates the selectors. SCRUM-284 supplies single_phase, two_phase, three_phase and unclassified counts in phase_distribution. In real API mode the phase card shows an unavailable state when the response omits that data.

SCRUM-285 and SCRUM-286 provide authenticated GET /faults/indicators for F-68–F-70. Its dates are both inclusive and its node filter is `node_id`; see SCRUM-290.

SCRUM-323 provides authenticated GET /history/transformers for F-71. It takes the date and scope parameters of GET /history and rejects any other one; see SCRUM-324.

SCRUM-331 adds `min_duration_filter` to GET /history: fuse faults and the phase distribution then count only faults longer than the threshold, and `minimum_duration_filter` says what was applied; see SCRUM-332.
