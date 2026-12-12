# NF-02 load test: historical queries with 50 concurrent users (SCRUM-339)

**NF-02 (Requirements Specification v2.4):** while up to 50 users are active at the same time, the system shall
return 95% of historical query responses within 2.0 seconds.

**Method (v2.4):** a load test with 50 concurrent users requesting 30-day aggregate and node-level history every
5 seconds for 15 minutes. **Pass:** the 95th-percentile response time is 2.0 s or less, with no HTTP 5xx errors.

> **Why the scenario is here.** SCRUM-338 (the reproducible scenario and fixtures, assigned to Yeison) was not
> available before the Sprint 7 delivery deadline, and SCRUM-339 depends on it. With Javier's approval, the scenario
> and fixtures below were prepared within SCRUM-339 so the test could run. This does not complete SCRUM-338. Yeison
> can review the scenario or replace it with his own.

## Result

**SCRUM-339 executed the NF-02 test. NF-02 is not met.**
- **Response time:** in the measured 15 minutes, the overall p95 was **11.4 s**, against 2.0 s. Every endpoint is
  over the limit.
- **Errors:** **0 HTTP 5xx**. Every response was a 200: no unexpected 4xx, no transport errors or timeouts.
- **Workload:** the system did not sustain the required workload.

One official run, on 2026-12-11 from 21:51:34 to 22:07:49 UTC. The first minute is the warm-up, so the measured
window is 21:52:34 to 22:07:49.

| Requests, measured phase (ms) | Count | Min | Median | Avg | p90 | **p95** | p99 | Max |
|---|---|---|---|---|---|---|---|---|
| **All** | 12,753 | 1,324 | 7,082 | 7,607 | 10,905 | **11,409** | 12,938 | 16,767 |
| `GET /history` | 4,251 | 1,638 | 6,611 | 6,584 | 8,327 | **8,784** | 9,524 | 11,624 |
| `GET /faults/indicators` | 4,251 | 1,324 | 5,684 | 5,718 | 7,501 | **8,014** | 8,906 | 11,542 |
| `GET /nodes/:name/telemetry` | 4,251 | 5,287 | 10,474 | 10,517 | 11,732 | **12,444** | 13,796 | 16,767 |

| NF-02 criterion | Required | Measured | Status |
|---|---|---|---|
| p95 of historical query responses | ≤ 2.0 s | 11.4 s | **Fail** |
| HTTP 5xx | 0 | 0 | Pass |

**Workload achieved:**
- **Target:** 50 users × one iteration every 5 s × 15 minutes = 9,000 iterations, 27,000 requests.
- **Started:** 4,251 iterations (12,753 requests, about 14 requests/s): **47% of the target**.
- **Missed:** **4,749 iterations** could not start on time, because all 50 users were still waiting for earlier
  responses. Over the whole run, warm-up included, k6 counted 5,042 `dropped_iterations` and 4,559 completed
  iterations.
- **Counting note:** run 1's script filtered missed iterations by the `phase` tag, which k6 does not attach to
  `dropped_iterations`, so the measured-phase figure was derived from those totals (9,000 − 4,251). The script
  now uses `{scenario:main}`, checked with a short run.
- **Bias:** with users saturated, the latencies above describe only the requests that were sent; the missed
  workload would only have made them worse.

| Other measures, measured phase | Value |
|---|---|
| Responses slower than the frontend's 10 s client timeout | 3,122 of 12,753 (24%): the browser would have shown an error |
| Unexpected 4xx, transport errors and timeouts (30 s) | 0, 0, 0 |
| Data received | 12.7 GB in the whole run, mostly the 30-day raw node telemetry (2.5–2.8 MB per iteration on average) |
| API process CPU | Average 7.0%, max 8.0% of the 16-thread host: **about one core, the Node.js main thread** |
| API process memory | Working set average 357 MB, max 397 MB; private max 433 MB |
| PostgreSQL container CPU | Average 68%, p95 122%, max 138% of one core |
| PostgreSQL container memory | About 950 MB of 6.7 GB |

### Reading of the failure (for follow-up, not optimized here)
- **The API process is the bottleneck.** It stayed at about one fully used core throughout, which is the limit of
  Node.js's single JavaScript thread. PostgreSQL used on average less than one of the 16 available cores. Requests
  queue in the API, so every endpoint is slow, including `/history` and `/faults/indicators`, which take about
  25–60 ms when the system is idle (smoke test).
- **Node telemetry is the heaviest request:** 30 days of raw Falcon and SMAC records, about 2.5 MB of JSON per node or more,
  which must be built and serialized on that thread.
- **Not observed as the cause:** the database pool, which uses node-postgres's default of 10 connections,
  unconfigured in `app.module.ts`. With the database below one core of CPU, it was not the measured limit. Whether
  it adds queueing would need its own measurement.
- **Candidate follow-ups, each needing its own approval and a new run:**
  1. reduce the 30-day node telemetry payload (aggregation or downsampling over long windows, or paging);
  2. run more than one API process (Node cluster or several containers);
  3. cache the aggregate history of identical 30-day selections.

  No backend change was made in SCRUM-339.

## What runs

| Item | Value |
|---|---|
| Users | 50 accounts, one per virtual user: 10 administrators, 20 circuit, 15 node and 5 single-fuse consultation users (`backend/test/load/nf02-load-users.mjs`) |
| Cadence | Fixed arrival rate of 50 iterations every 5 s (k6 `constant-arrival-rate`, 50 VUs). An iteration that cannot start on time is a `dropped_iterations` (missed iteration). |
| One iteration | In parallel, as the browser does: the 30-day Historical Analysis view, `GET /history` and `GET /faults/indicators` (the frontend's query strings, the user's whole scope), and the 30-day history of one node of the user's scope, `GET /nodes/:name/telemetry` |
| Range | Bogotá days 2026-11-09 to 2026-12-08 (30 days), the last 30 days of the dataset |
| Duration | 1-minute warm-up (`phase:warmup`, **not measured**), then **15 minutes measured** (`phase:main`) |
| Pass criteria (k6 thresholds) | `http_req_duration{phase:main}` p(95) ≤ 2000 ms, and `server_errors{phase:main}` = 0 |
| Also recorded | Per-endpoint distribution, unexpected 4xx, transport errors and timeouts (30 s request timeout), responses over the frontend's 10 s client timeout, missed iterations, API CPU and memory, PostgreSQL container CPU and memory |

The k6 script is `backend/test/load/nf02-history.k6.js`.

## Environment

| Item | Value |
|---|---|
| Code under test | `develop` at `a2126c0` (PR #130), built with `npm run build`, run with `node dist/main.js` |
| Host | One laptop: AMD Ryzen 7 5700U (8 cores, 16 threads), 13.8 GB RAM, Windows 11. Docker Desktop 29.8.0 VM: 16 CPUs, 6.7 GB |
| API | Node.js v24.15.0, one process on the host, port 3920; database pool at its default (node-postgres, 10 connections) |
| Database | PostgreSQL 15.19 (`postgres:15` container `colbits-perf-327`, `127.0.0.1:55433`), database `perf366` |
| Load generator | k6 1.0.0, `grafana/k6:1.0.0` (`sha256:f21270290d702cbf0a7d6ba5d7ed100b63bcb233b558b885ed787547b3488279`), in Docker on the same host, reaching the API at `host.docker.internal` |

## Dataset

`perf366` is a disposable database generated with the project's synthetic data generator, for the SCRUM-327 export
benchmark: `npm run generate -- --reset --days 366 --scenarios demo --end 2026-12-09T00:00:00Z`.
- **Size:** 1.9 GB. 366 days of telemetry (2025-12-08 to 2026-12-08): 5,797,384 Falcon rows and 527,003 rows in
  each SMAC table.
- **Network:** 2 zones, 3 substations, 5 circuits, 50 nodes, 180 devices (165 fuses, 15 transformers).
- **Faults:** 20 alarms from the generator's demo scenarios.

No real data was used.

## How to reproduce

From `backend/`, with Docker running and the disposable database available:

```bash
# 1. Build the API under test and start it against the disposable database.
npm run build
DB_HOST=127.0.0.1 DB_PORT=55433 DB_USER=postgres DB_PASSWORD=<disposable> DB_NAME=perf366 \
JWT_SECRET=<random> PORT=3920 FALCON_INACTIVITY_HOURS=9 SMAC_INACTIVITY_HOURS=3 node dist/main.js

# 2. Create the 50 load-test accounts (refuses any database other than perf30/perf366; can run again).
#    <work> is any folder; <work>/password.txt holds the accounts' password.
DB_HOST=127.0.0.1 DB_PORT=55433 DB_USER=postgres DB_PASSWORD=<disposable> DB_NAME=perf366 \
node test/load/nf02-load-users.mjs <work>/password.txt <work>/users.json

# 3. Run the test (1-minute warm-up, then 15 minutes measured). k6 exits non-zero if NF-02 fails.
docker run --rm -v "$PWD/test/load:/scripts:ro" -v "<work>:/work" grafana/k6:1.0.0 run \
  -e BASE_URL=http://host.docker.internal:3920 -e USERS_FILE=/work/users.json \
  -e PASSWORD_FILE=/work/password.txt -e FROM_DAY=2026-11-09 -e TO_DAY=2026-12-08 \
  --summary-export /work/summary.json /scripts/nf02-history.k6.js
```

For a quick check, `-e WARMUP_DURATION=5s -e MAIN_DURATION=30s` with a smaller users file runs the same scenario
briefly.

The summary export contains the session tokens of the run under `setup_data`. Remove that entry before sharing a
summary:
`node -e "const fs=require('fs'),f=process.argv[1],j=JSON.parse(fs.readFileSync(f,'utf8'));delete j.setup_data;fs.writeFileSync(f,JSON.stringify(j,null,2))" <work>/summary.json`.

## Evidence

In `docs/performance/evidence/2026-12-11-run1/`:

| File | Content |
|---|---|
| `k6-summary.json` | k6 `--summary-export` of the official run: every metric, per endpoint and phase, and the threshold results (in this export, `true` means the threshold was crossed) |
| `k6-output.txt` | k6's end-of-test report and exit code 99 (thresholds crossed) |
| `smoke-k6-summary.json` | The smoke run before it: 4 users (one administrator, one circuit, one node and one single-fuse user), 5 s warm-up and 30 s measured, all 200, p95 0.58 s |
| `api-cpu.csv`, `api-memory.csv` | API process CPU (% of the host, every 2 s) and memory (MB, every 250 ms) |
| `db-container.csv` | PostgreSQL container CPU (% of one core) and memory, every 5 s (`docker stats`) |

The `setup_data` entry, which holds the 50 session tokens of the run, was removed from both k6 summaries before
they were committed. Remove it the same way from any new summary before sharing it.

## Limitations
- **One run.** A second official run did not fit before the delivery deadline. The failure margin (p95 5.7 times
  the limit) makes the verdict unlikely to change, but repeatability is not shown.
- **One machine.** The load generator, the API and PostgreSQL shared one laptop, so there is no network time. The
  API was bound to one core in any case, and the host had spare cores. A production server with different hardware
  can give different absolute numbers.
- **Synthetic data, thin in faults.** `perf366` carries a realistic telemetry volume but only 20 alarms, so
  `/history` and `/faults/indicators` do less fault work than with real fault rates.
- **The scenario is an interpretation of "30-day aggregate and node-level history".**
  - The two Historical Analysis requests use the user's whole scope.
  - The node view uses its 30-day window (its default is 7 days).
  - `GET /history/transformers` (shown only after PR #128) and the dashboard requests (`/faults/resolved`,
    `/device/inactive`) are not included.
- **Two k6 scenarios.** The warm-up and the measured phase are separate k6 scenarios of 50 VUs each, so k6 reports `vus_max` = 100. Warm-up iterations still running when the measured phase starts can overlap it for a few seconds; at most 50 VUs ran in each phase.
- **Develop at `a2126c0`.** Later changes (PR #128, #129, SCRUM-325) are not measured.
- **SCRUM-338.** The scenario and fixtures were prepared here because SCRUM-338 was not available. SCRUM-338
  remains Yeison's task.
