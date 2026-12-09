// Central runtime configuration, driven by environment variables.
// Pass values with `k6 run -e BASE_URL=https://... tests/load.js`
// or via the run script, which loads them from .env.

export const BASE_URL = (__ENV.BASE_URL || 'https://qaauto-api.workforgeshift.dev').replace(/\/$/, '');

// The organization all tests work in, sent as the x-organization-id header on
// organization-level calls (see lib/api.js). Default: OrgFlow9 in QA (must be LIVE).
export const ORGANIZATION_ID = __ENV.ORGANIZATION_ID || '69a3bec5-8ae2-4046-a814-51bbb3f42a19';

// Shared pass/fail criteria. Tests can extend or override these.
export const defaultThresholds = {
  http_req_failed: ['rate<0.01'], // < 1% errors
  http_req_duration: ['p(95)<500', 'p(99)<1000'], // ms
  checks: ['rate>0.99'],
};

// Request names used as the `name` tag in lib/auth.js and lib/api.js.
// Add new endpoints here so they get their own row in the HTML report.
export const ENDPOINTS = [
  'POST /auth/login',
  'GET /organizations',
  'GET /organizations/{id}',
  'POST /organizations',
  'GET /users?status=ACTIVE',
  'POST /users',
  'GET /hierarchy-nodes',
  'GET /hierarchy-nodes?parentPublicId',
  'GET /learning-library/topics',
];

// Thresholds that always pass. k6 only reports per-endpoint numbers for metrics that
// have a threshold, so these make it track each endpoint separately.
// lib/report.js hides them from the threshold list.
export const TRACKING_EXPRS = ['max>=0', 'rate>=0', 'count>=0'];

// Wraps a test's options with per-endpoint tracking and extra percentiles.
// Thresholds a test already defines for an endpoint are kept as-is.
// extraNames: additional request names (tags) a test uses, e.g. one per test case.
export function withReporting(options, extraNames = []) {
  const thresholds = { ...(options.thresholds || {}) };
  for (const name of [...ENDPOINTS, ...extraNames]) {
    const add = (metric, expr) => {
      const key = `${metric}{name:${name}}`;
      if (!thresholds[key]) thresholds[key] = [expr];
    };
    add('http_req_duration', 'max>=0');
    add('http_req_failed', 'rate>=0');
    add('http_reqs', 'count>=0');
  }
  return {
    summaryTrendStats: ['avg', 'min', 'med', 'max', 'p(90)', 'p(95)', 'p(99)', 'count'],
    ...options,
    thresholds,
  };
}
