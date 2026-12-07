// Central runtime configuration, driven by environment variables.
// Pass values with `k6 run -e BASE_URL=https://... tests/load.js`
// or via the run script, which loads them from .env.

export const BASE_URL = (__ENV.BASE_URL || 'https://quickpizza.grafana.com').replace(/\/$/, '');

// Optional auth token. Never hard-code secrets in test files.
export const AUTH_TOKEN = __ENV.AUTH_TOKEN || '';

export function defaultHeaders(extra = {}) {
  const headers = { 'Content-Type': 'application/json', Accept: 'application/json', ...extra };
  if (AUTH_TOKEN) headers.Authorization = `Bearer ${AUTH_TOKEN}`;
  return headers;
}

// Shared pass/fail criteria. Tests can extend or override these.
export const defaultThresholds = {
  http_req_failed: ['rate<0.01'], // < 1% errors
  http_req_duration: ['p(95)<500', 'p(99)<1000'], // ms
  checks: ['rate>0.99'],
};
