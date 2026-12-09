// Authenticated API calls for the Workforge Shift API.
// Each VU logs in once, reuses its token, and re-logs in once if a call returns 401.
//
// Organization context: the login token never carries an organization (organizationId is null).
// Organization-level endpoints (users, hierarchy nodes, learning library) instead need the
// `x-organization-id` header, which is what the admin web app sends. It is set from
// ORGANIZATION_ID (lib/config.js). Platform endpoints (/organizations) are sent without it.
import http from 'k6/http';
import { check } from 'k6';
import exec from 'k6/execution';
import { BASE_URL, ORGANIZATION_ID } from './config.js';
import { getCredentials, login } from './auth.js';

let session = null; // per-VU (module state is not shared between VUs)

function ensureSession(force = false) {
  if (!session || force) session = login(getCredentials());
  return session;
}

// orgScoped: send the x-organization-id header (true for everything except /organizations).
function authRequest(method, path, name, { body = null, orgScoped = true } = {}) {
  const send = () =>
    http.request(method, `${BASE_URL}${path}`, body === null ? null : JSON.stringify(body), {
      headers: {
        Authorization: `Bearer ${session.accessToken}`,
        Accept: 'application/json',
        ...(body === null ? {} : { 'Content-Type': 'application/json' }),
        ...(orgScoped ? { 'x-organization-id': ORGANIZATION_ID } : {}),
      },
      tags: { name },
    });

  if (!ensureSession()) return null;
  let res = send();
  if (res.status === 401 && ensureSession(true)) res = send(); // token expired
  return res;
}

function safeJson(res) {
  try {
    return res.json();
  } catch (_) {
    return null;
  }
}

function logFailure(label, res) {
  if (res.status < 200 || res.status >= 300) {
    const body = safeJson(res);
    console.warn(`${label}: HTTP ${res.status}${body && body.code ? ` ${body.code}: ${body.message}` : ''}`);
  }
}

// Paginated list response. Most endpoints return { items[], page, pageSize, total };
// the users list returns { rows[], page, pageSize, totalPages, ... } instead (itemsKey: 'rows').
function checkPage(label, res, page, pageSize, itemsKey = 'items') {
  const body = safeJson(res);
  logFailure(label, res);
  const list = body && body[itemsKey];
  return check(res, {
    [`${label}: status is 200`]: (r) => r.status === 200,
    [`${label}: has ${itemsKey} array`]: () => Array.isArray(list),
    [`${label}: ${itemsKey} <= pageSize`]: () => Array.isArray(list) && list.length <= pageSize,
    [`${label}: page matches`]: () => !!body && body.page === page,
  });
}

// ---- Platform endpoints (no organization header) ----

export function getOrganizations(page = 1, pageSize = 50) {
  const res = authRequest('GET', `/api/v1/organizations?page=${page}&pageSize=${pageSize}`, 'GET /organizations', { orgScoped: false });
  if (res) checkPage('organizations', res, page, pageSize);
  return res;
}

// Gets one organization's details.
export function getOrganization(publicId) {
  const res = authRequest('GET', `/api/v1/organizations/${publicId}`, 'GET /organizations/{id}', { orgScoped: false });
  if (!res) return null;
  logFailure('getOrganization', res);
  check(res, {
    'getOrganization: status is 200': (r) => r.status === 200,
    'getOrganization: publicId matches': (r) => {
      try {
        return r.json('publicId') === publicId;
      } catch (_) {
        return false;
      }
    },
  });
  return res;
}

// Creates an organization. `org` follows the API spec (name, domainName, address and contact fields).
// WARNING: writes real data. domainName must be unique. Not used by the tests at the moment.
export function createOrganization(org) {
  const res = authRequest('POST', '/api/v1/organizations', 'POST /organizations', { body: org, orgScoped: false });
  if (!res) return null;
  logFailure('createOrganization', res);
  check(res, {
    'createOrganization: status is 2xx': (r) => r.status >= 200 && r.status < 300,
  });
  return res;
}

// For setup(): checks once that ORGANIZATION_ID exists and is LIVE, and aborts the test otherwise
// (instead of letting every VU fail). Returns { publicId, name, status }.
export function requireLiveOrganization() {
  const res = getOrganization(ORGANIZATION_ID);
  const body = res && res.status === 200 ? safeJson(res) : null;
  if (!body) {
    exec.test.abort(`Organization ${ORGANIZATION_ID} not found or not accessible (HTTP ${res ? res.status : 'n/a'}); check ORGANIZATION_ID.`);
  }
  if (body.status !== 'LIVE') {
    exec.test.abort(`Organization "${body.name}" (${ORGANIZATION_ID}) is ${body.status}, not LIVE.`);
  }
  console.log(`Organization: ${body.name} (${ORGANIZATION_ID}), status ${body.status}`);
  return { publicId: body.publicId, name: body.name, status: body.status };
}

// ---- Organization-level endpoints (send x-organization-id) ----

// Generic users list call. filters: ['COLUMN:value', ...] (AND-ed; see API.md), search: free text.
// name: request tag, so each test case gets its own row in the report.
// Returns { res, body } (body = parsed JSON or null). Does not run checks; callers do.
export function listUsers({ page = 1, pageSize = 25, filters = [], search = null, name = 'GET /users' } = {}) {
  const qs = [
    ...filters.map((f) => `filter%5B%5D=${encodeURIComponent(f)}`),
    ...(search ? [`search=${encodeURIComponent(search)}`] : []),
    `page=${page}`,
    `pageSize=${pageSize}`,
  ].join('&');
  const res = authRequest('GET', `/api/v1/users?${qs}`, name);
  if (res) logFailure(name, res);
  return { res, body: res ? safeJson(res) : null };
}

// Values offered for a users-list filter column. Response: [{ label, value }].
export function getUserFilterValues(column, name = 'GET /users/filter-values') {
  const res = authRequest('GET', `/api/v1/users/filter-values?column=${encodeURIComponent(column)}`, name);
  if (res) logFailure(name, res);
  return { res, body: res ? safeJson(res) : null };
}

// Response: { rows[], page, pageSize, totalPages, ... }
export function getActiveUsers(page = 1, pageSize = 25) {
  const res = authRequest('GET', `/api/v1/users?filter%5B%5D=STATUS:ACTIVE&page=${page}&pageSize=${pageSize}`, 'GET /users?status=ACTIVE');
  if (res) checkPage('users', res, page, pageSize, 'rows');
  return res;
}

// Lists learning library topics (learning modules). Response: { items[], page, pageSize, total }
export function getLearningTopics(page = 1, pageSize = 10) {
  const res = authRequest('GET', `/api/v1/learning-library/topics?page=${page}&pageSize=${pageSize}`, 'GET /learning-library/topics');
  if (res) checkPage('learningTopics', res, page, pageSize);
  return res;
}

// Lists hierarchy nodes: the top level without a parent, or the children of parentPublicId.
// Response: a plain array of { publicId, name, level, parentPublicId? }. Node IDs are what
// users are attached to (nodePublicId).
export function getHierarchyNodes(parentPublicId = null) {
  const path = parentPublicId ? `/api/v1/hierarchy-nodes?parentPublicId=${parentPublicId}` : '/api/v1/hierarchy-nodes';
  const name = parentPublicId ? 'GET /hierarchy-nodes?parentPublicId' : 'GET /hierarchy-nodes';
  const label = parentPublicId ? 'hierarchyChildren' : 'hierarchyNodes';
  const res = authRequest('GET', path, name);
  if (!res) return null;
  logFailure(label, res);
  const body = safeJson(res);
  const checks = {
    [`${label}: status is 200`]: (r) => r.status === 200,
    [`${label}: is an array`]: () => Array.isArray(body),
  };
  if (parentPublicId) {
    checks[`${label}: all have the requested parent`] = () => Array.isArray(body) && body.every((n) => n.parentPublicId === parentPublicId);
  }
  check(res, checks);
  return res;
}

// Creates a user. `user` follows the API spec (employeeId, nodePublicId, fields, grantRoles).
// WARNING: writes real data. Callers must use unique username/employeeId per call.
export function createUser(user) {
  const res = authRequest('POST', '/api/v1/users', 'POST /users', { body: user });
  if (!res) return null;
  logFailure('createUser', res);
  check(res, {
    'createUser: status is 2xx': (r) => r.status >= 200 && r.status < 300,
  });
  return res;
}
