// Login test: a single user logs in a fixed number of times (default 10).
// Override with: ./run.sh login -e LOGIN_ITERATIONS=50
import { withReporting } from '../lib/config.js';
import { sleep } from 'k6';
import { getCredentials, login } from '../lib/auth.js';
import { buildSummary } from '../lib/summary.js';

export const options = withReporting({
  scenarios: {
    single_user_login: {
      executor: 'per-vu-iterations',
      vus: 1,
      iterations: Number(__ENV.LOGIN_ITERATIONS || 10),
      maxDuration: '2m',
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    'http_req_duration{name:POST /auth/login}': ['p(95)<1000'],
    checks: ['rate==1'],
  },
});

export function setup() {
  return getCredentials();
}

export default function (creds) {
  login(creds);
  sleep(1); // spacing between logins to avoid tripping rate limits
}

const JOURNEY = {
  summary: 'A single user logs in repeatedly to measure login response time.',
  steps: [
    {
      when: 'Every iteration',
      request: 'POST /api/v1/auth/login',
      purpose: 'Log in with the .env account (a fresh login each time)',
      checks: 'status 200; accessToken, refreshToken and mustChangePassword returned',
    },
    { when: 'Every iteration', request: '(no request)', purpose: 'Wait 1 s to avoid tripping rate limits', checks: '' },
  ],
};

export const handleSummary = buildSummary('login', { options, journey: JOURNEY });
