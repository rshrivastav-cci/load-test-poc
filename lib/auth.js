// Authentication helpers for the Workforge Shift API.
import http from 'k6/http';
import { check } from 'k6';
import exec from 'k6/execution';
import { BASE_URL } from './config.js';

export const LOGIN_PATH = '/api/v1/auth/login';

export function getCredentials() {
  const usernameOrEmail = __ENV.LOGIN_USERNAME || '';
  const password = __ENV.LOGIN_PASSWORD || '';
  if (!usernameOrEmail || !password) {
    exec.test.abort('LOGIN_USERNAME and LOGIN_PASSWORD must be set in .env');
  }
  return { usernameOrEmail, password };
}

// Logs in and returns { accessToken, refreshToken, mustChangePassword }, or null on failure.
// Tokens are never logged.
export function login({ usernameOrEmail, password }) {
  const res = http.post(`${BASE_URL}${LOGIN_PATH}`, JSON.stringify({ usernameOrEmail, password }), {
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    tags: { name: 'POST /auth/login' },
  });

  // Abort on bad credentials so we don't hammer the account into a lockout.
  if (res.status === 401 || res.status === 403) {
    exec.test.abort(`Login rejected with HTTP ${res.status}; check LOGIN_USERNAME / LOGIN_PASSWORD`);
  }

  let body = null;
  try {
    body = res.json();
  } catch (_) {
    // Non-JSON body; checks below will fail.
  }

  const ok = check(res, {
    'login: status is 200': (r) => r.status === 200,
    'login: has accessToken': () => !!(body && typeof body.accessToken === 'string' && body.accessToken),
    'login: has refreshToken': () => !!(body && typeof body.refreshToken === 'string' && body.refreshToken),
    'login: mustChangePassword is boolean': () => !!body && typeof body.mustChangePassword === 'boolean',
  });

  if (!ok) {
    console.warn(`Login check failed: HTTP ${res.status}`);
    return null;
  }
  return {
    accessToken: body.accessToken,
    refreshToken: body.refreshToken,
    mustChangePassword: body.mustChangePassword,
  };
}
