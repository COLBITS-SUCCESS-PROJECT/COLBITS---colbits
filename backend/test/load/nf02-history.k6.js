/**
 * SCRUM-339 · NF-02 load test (k6). Prepared within SCRUM-339 because the SCRUM-338 scenario was not
 * available; see docs/performance/nf-02-load-test.md for the method, the invocation and the results.
 *
 * NF-02: 50 concurrent users request 30-day aggregate and node-level history every 5 seconds for 15
 * minutes. Pass if the 95th-percentile response time is 2.0 s or less, with no HTTP 5xx.
 *
 * - 50 authenticated accounts (nf02-load-users.mjs), one per virtual user, each with its own scope.
 * - Every 5 s each user loads, in parallel as the browser does, the 30-day Historical Analysis view
 *   (GET /history and GET /faults/indicators, the frontend's query strings) and the 30-day history of
 *   one node of its scope (GET /nodes/:name/telemetry). The arrival rate is fixed: an iteration that
 *   cannot start on time is counted by k6 as dropped_iterations (a missed iteration).
 * - A 1-minute warm-up runs first, tagged phase=warmup; only phase=main (15 minutes) is measured.
 *
 * Environment (-e): BASE_URL, USERS_FILE, PASSWORD_FILE, FROM_DAY and TO_DAY (the inclusive 30-day
 * range as YYYY-MM-DD, Bogotá days), and optionally MAIN_DURATION and WARMUP_DURATION.
 */
import http from 'k6/http';
import { check, fail } from 'k6';
import { Counter, Rate } from 'k6/metrics';

const BASE_URL = __ENV.BASE_URL;
const USERS = JSON.parse(open(__ENV.USERS_FILE));
const PASSWORD = open(__ENV.PASSWORD_FILE).trim();
const FROM_DAY = __ENV.FROM_DAY;
const TO_DAY = __ENV.TO_DAY;
const WARMUP = __ENV.WARMUP_DURATION || '1m';
const MAIN = __ENV.MAIN_DURATION || '15m';
const VUS = USERS.length;
const PERIOD = '5s';
const REQUEST_TIMEOUT = '30s';
// The frontend's httpClient gives up after 10 s.
const CLIENT_TIMEOUT_MS = 10000;

if (!BASE_URL || !FROM_DAY || !TO_DAY)
  fail('BASE_URL, FROM_DAY and TO_DAY are required');

/** The day after an inclusive end day, for the half-open GET /history and node telemetry ranges. */
function nextDay(day) {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

// The query strings of the frontend (history.api.ts, indicators.api.ts, nodes.api.ts), all scope.
const HISTORY_QUERY = `from=${encodeURIComponent(`${FROM_DAY}T00:00:00-05:00`)}&to=${encodeURIComponent(`${nextDay(TO_DAY)}T00:00:00-05:00`)}`;
const INDICATORS_QUERY = `from=${encodeURIComponent(`${FROM_DAY}T00:00:00.000-05:00`)}&to=${encodeURIComponent(`${TO_DAY}T23:59:59.999-05:00`)}`;
const TELEMETRY_QUERY = `from=${encodeURIComponent(new Date(`${FROM_DAY}T00:00:00-05:00`).toISOString())}&to=${encodeURIComponent(new Date(`${nextDay(TO_DAY)}T00:00:00-05:00`).toISOString())}`;

const serverErrors = new Counter('server_errors');
const unexpected4xx = new Counter('unexpected_4xx');
const transportErrors = new Counter('transport_errors');
const overClientTimeout = new Counter('over_client_timeout');
const okResponses = new Rate('ok_responses');

const scenario = (phase, startTime, duration) => ({
  executor: 'constant-arrival-rate',
  rate: VUS,
  timeUnit: PERIOD,
  duration,
  startTime,
  preAllocatedVUs: VUS,
  maxVUs: VUS,
  tags: { phase },
});

export const options = {
  scenarios: {
    warmup: scenario('warmup', '0s', WARMUP),
    main: scenario('main', WARMUP, MAIN),
  },
  thresholds: {
    // NF-02 pass criteria, measured phase only.
    'http_req_duration{phase:main}': ['p(95)<=2000'],
    'server_errors{phase:main}': ['count==0'],
    // Reported per endpoint (no extra criterion): thresholds make k6 keep the submetrics.
    'http_req_duration{phase:main,endpoint:history}': ['p(95)<=2000'],
    'http_req_duration{phase:main,endpoint:indicators}': ['p(95)<=2000'],
    'http_req_duration{phase:main,endpoint:node_telemetry}': ['p(95)<=2000'],
    'unexpected_4xx{phase:main}': ['count>=0'],
    'transport_errors{phase:main}': ['count>=0'],
    'over_client_timeout{phase:main}': ['count>=0'],
    'ok_responses{phase:main}': ['rate>=0'],
    // dropped_iterations carries the scenario name, not the scenario's custom tags.
    'dropped_iterations{scenario:main}': ['count>=0'],
  },
  summaryTrendStats: [
    'min',
    'med',
    'avg',
    'p(90)',
    'p(95)',
    'p(99)',
    'max',
    'count',
  ],
  setupTimeout: '120s',
};

export function setup() {
  return USERS.map((user) => {
    const response = http.post(
      `${BASE_URL}/auth/login`,
      JSON.stringify({ username: user.username, password: PASSWORD }),
      {
        headers: { 'Content-Type': 'application/json' },
        tags: { endpoint: 'login' },
      },
    );
    if (response.status !== 200)
      fail(`login ${user.username}: HTTP ${response.status}`);
    return { token: response.json('access_token'), node: user.node };
  });
}

/** Counts one response; the scenario's phase tag is added by k6 to every metric. */
function record(response, endpoint) {
  const tags = { endpoint };
  if (response.status === 0) transportErrors.add(1, tags);
  else if (response.status >= 500) serverErrors.add(1, tags);
  else if (response.status >= 400) unexpected4xx.add(1, tags);
  if (response.timings.duration > CLIENT_TIMEOUT_MS)
    overClientTimeout.add(1, tags);
  okResponses.add(response.status === 200, tags);
}

export default function (accounts) {
  const account = accounts[(__VU - 1) % accounts.length];
  const params = (endpoint) => ({
    headers: { Authorization: `Bearer ${account.token}` },
    timeout: REQUEST_TIMEOUT,
    tags: { endpoint },
  });
  const responses = http.batch([
    ['GET', `${BASE_URL}/history?${HISTORY_QUERY}`, null, params('history')],
    [
      'GET',
      `${BASE_URL}/faults/indicators?${INDICATORS_QUERY}`,
      null,
      params('indicators'),
    ],
    [
      'GET',
      `${BASE_URL}/nodes/${encodeURIComponent(account.node)}/telemetry?${TELEMETRY_QUERY}`,
      null,
      params('node_telemetry'),
    ],
  ]);
  ['history', 'indicators', 'node_telemetry'].forEach((endpoint, index) =>
    record(responses[index], endpoint),
  );
  check(responses, {
    'all three answered 200': (all) =>
      all.every((response) => response.status === 200),
  });
}
