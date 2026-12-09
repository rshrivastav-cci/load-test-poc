// Users list test: pagination, every filter column, search and filter-values, under concurrent load.
// Read-only. Settings (VUs, calls per case, page size) are in load-profiles.json, section "usersList".
//
//   ./run.sh users-list
//
// 1. setup() runs once: checks the organization is LIVE, loads the values for every filter column,
//    and verifies pagination: first 2 + last 2 pages (no duplicates, correct row counts) and the
//    page after the last is empty.
// 2. Then `vus` virtual users share callsPerCase x (number of cases) calls. Each call is the next
//    case in round-robin order, so every case gets the same number of calls, spread over the run.
//    Each case has its own request name, so the report shows response times per case.
import { check, group, sleep } from 'k6';
import exec from 'k6/execution';
import { defaultThresholds, withReporting } from '../lib/config.js';
import { getUserFilterValues, listUsers, requireLiveOrganization } from '../lib/api.js';
import { loadUsersListSettings } from '../lib/profiles.js';
import { buildSummary } from '../lib/summary.js';

const S = loadUsersListSettings();
const SETUP_NAME = 'users 00 setup checks';

const FILTER_COLUMNS = ['STATUS', 'ROLES', 'REGION', 'LOCATION', 'LEVEL_3', 'LEVEL_4', 'EMPLOYEE', 'EMPLOYEE_ID'];

// How each filter column appears in a row, used to check that results really match the filter.
// hierarchyCells keys are hierarchy levels: 1 = region, 2 = location, 3 and 4 = lower levels.
const ROW_MATCHES = {
  STATUS: (r, v) => r.status === v,
  ROLES: (r, v) => Array.isArray(r.roles) && r.roles.includes(v),
  REGION: (r, v) => !!r.hierarchyCells && r.hierarchyCells['1'] === v,
  LOCATION: (r, v) => !!r.hierarchyCells && r.hierarchyCells['2'] === v,
  LEVEL_3: (r, v) => !!r.hierarchyCells && r.hierarchyCells['3'] === v,
  LEVEL_4: (r, v) => !!r.hierarchyCells && r.hierarchyCells['4'] === v,
  EMPLOYEE: (r, v) => r.fullName === v,
  EMPLOYEE_ID: (r, v) => r.employeeId === v,
};

const pick = (list) => list[Math.floor(Math.random() * list.length)];
const rowsOf = (body) => (body && Array.isArray(body.rows) ? body.rows : null);
const matchingOf = (body) => (body && body.footerCount ? body.footerCount.matching : undefined);

// Checks every users-list response gets, plus case-specific ones. Check names start with the case
// label so the report's checks table shows them per case. Never includes filter values (names/IDs).
function checkList(label, res, body, page, extra = {}) {
  const rows = rowsOf(body);
  return check(res, {
    [`${label}: status is 200`]: (r) => r.status === 200,
    [`${label}: has rows array`]: () => rows !== null,
    [`${label}: page matches`]: () => !!body && body.page === page,
    [`${label}: rows <= pageSize`]: () => rows !== null && rows.length <= S.pageSize,
    ...extra,
  });
}

// Expected rows on a page: full pages before the last, the remainder on the last.
function expectedRows(body, page) {
  const total = matchingOf(body);
  if (typeof total !== 'number' || typeof body.totalPages !== 'number') return undefined;
  if (page < body.totalPages) return S.pageSize;
  if (page === body.totalPages) return total - (body.totalPages - 1) * S.pageSize;
  return 0;
}

// ---- Cases ----

function pageCase(num, title, pageFn) {
  const name = `users ${num} ${title}`;
  return {
    name,
    request: `GET /api/v1/users?page={${title}}&pageSize=${S.pageSize}`,
    purpose: `List users, ${title}`,
    checks: 'status 200; rows array; page matches; rows ≤ pageSize; row count is right for that page',
    run: (data) => {
      const page = pageFn(data.totalPages);
      const { res, body } = listUsers({ page, pageSize: S.pageSize, name });
      if (!res) return;
      checkList(title, res, body, page, {
        [`${title}: row count is right for the page`]: () => rowsOf(body) !== null && rowsOf(body).length === expectedRows(body, page),
      });
    },
  };
}

function filterCase(num, column) {
  const name = `users ${num} filter ${column}`;
  const label = `filter ${column}`;
  const mustFind = column === 'EMPLOYEE' || column === 'EMPLOYEE_ID'; // values are existing users
  return {
    name,
    request: `GET /api/v1/users?filter[]=${column}:{random value}&page=1&pageSize=${S.pageSize}`,
    purpose: `Filter by ${column}, using a random value from its filter-values list`,
    checks: `status 200; rows array; page matches; rows ≤ pageSize; every row matches the filter${mustFind ? '; at least one user found' : ''}`,
    run: (data) => {
      const values = data.values[column];
      if (!values || !values.length) return;
      const value = pick(values);
      const { res, body } = listUsers({ filters: [`${column}:${value}`], pageSize: S.pageSize, name });
      if (!res) return;
      const extra = {
        [`${label}: every row matches the filter`]: () => rowsOf(body) !== null && rowsOf(body).every((r) => ROW_MATCHES[column](r, value)),
      };
      if (mustFind) extra[`${label}: at least one user found`] = () => (matchingOf(body) || 0) >= 1;
      checkList(label, res, body, 1, extra);
    },
  };
}

const combinedCase = {
  name: 'users 13 filters combined',
  request: `GET /api/v1/users?filter[]=STATUS:ACTIVE&filter[]=REGION:{random}&filter[]=ROLES:{random}&page=1&pageSize=${S.pageSize}`,
  purpose: 'Three filters at once (they are AND-ed): active users in a random region with a random role',
  checks: 'status 200; rows array; page matches; rows ≤ pageSize; every row matches all three filters',
  run: (data) => {
    if (!data.values.REGION.length || !data.values.ROLES.length) return;
    const region = pick(data.values.REGION);
    const role = pick(data.values.ROLES);
    const { res, body } = listUsers({
      filters: ['STATUS:ACTIVE', `REGION:${region}`, `ROLES:${role}`],
      pageSize: S.pageSize,
      name: 'users 13 filters combined',
    });
    if (!res) return;
    checkList('filters combined', res, body, 1, {
      'filters combined: every row matches all filters': () =>
        rowsOf(body) !== null &&
        rowsOf(body).every((r) => ROW_MATCHES.STATUS(r, 'ACTIVE') && ROW_MATCHES.REGION(r, region) && ROW_MATCHES.ROLES(r, role)),
    });
  },
};

const searchIdCase = {
  name: 'users 14 search employee ID',
  request: `GET /api/v1/users?search={random employee ID}&page=1&pageSize=${S.pageSize}`,
  purpose: 'Search for an exact employee ID',
  checks: 'status 200; rows array; page matches; rows ≤ pageSize; that employee is in the results',
  run: (data) => {
    if (!data.values.EMPLOYEE_ID.length) return;
    const term = pick(data.values.EMPLOYEE_ID);
    const { res, body } = listUsers({ search: term, pageSize: S.pageSize, name: 'users 14 search employee ID' });
    if (!res) return;
    checkList('search employee ID', res, body, 1, {
      'search employee ID: employee found': () => rowsOf(body) !== null && rowsOf(body).some((r) => r.employeeId === term),
    });
  },
};

const searchNameCase = {
  name: 'users 15 search partial name',
  request: `GET /api/v1/users?search={first 3 letters of a random name}&page=1&pageSize=${S.pageSize}`,
  purpose: 'Search with a partial name (first 3 letters of a real user\'s name)',
  checks: 'status 200; rows array; page matches; rows ≤ pageSize; at least one user found',
  run: (data) => {
    if (!data.values.EMPLOYEE.length) return;
    const term = pick(data.values.EMPLOYEE).trim().slice(0, 3);
    const { res, body } = listUsers({ search: term, pageSize: S.pageSize, name: 'users 15 search partial name' });
    if (!res) return;
    checkList('search partial name', res, body, 1, {
      'search partial name: at least one user found': () => (matchingOf(body) || 0) >= 1,
    });
  },
};

const filterValuesCase = {
  name: 'users 16 filter-values',
  request: 'GET /api/v1/users/filter-values?column={random column}',
  purpose: 'Load the value list for a random filter column (what the web app does when a filter is opened)',
  checks: 'status 200; array; every entry has label and value',
  run: () => {
    const { res, body } = getUserFilterValues(pick(FILTER_COLUMNS), 'users 16 filter-values');
    if (!res) return;
    check(res, {
      'filter-values: status is 200': (r) => r.status === 200,
      'filter-values: is an array': () => Array.isArray(body),
      'filter-values: entries have label and value': () => Array.isArray(body) && body.every((v) => v && 'label' in v && 'value' in v),
    });
  },
};

const CASES = [
  pageCase('01', 'page 1', () => 1),
  pageCase('02', 'page 2', (n) => Math.min(2, n)),
  pageCase('03', 'second-to-last page', (n) => Math.max(1, n - 1)),
  pageCase('04', 'last page', (n) => Math.max(1, n)),
  ...FILTER_COLUMNS.map((c, i) => filterCase(String(5 + i).padStart(2, '0'), c)),
  combinedCase,
  searchIdCase,
  searchNameCase,
  filterValuesCase,
];

export const options = withReporting(
  {
    scenarios: {
      users_list: {
        executor: 'shared-iterations',
        vus: S.vus,
        iterations: S.callsPerCase * CASES.length,
        maxDuration: S.maxDuration,
      },
    },
    thresholds: defaultThresholds,
  },
  [SETUP_NAME, ...CASES.map((c) => c.name)],
);

// ---- Setup: discovery + functional pagination check (runs once) ----

export function setup() {
  const organization = requireLiveOrganization();

  const values = {};
  group('setup: filter values', () => {
    for (const column of FILTER_COLUMNS) {
      const { res, body } = getUserFilterValues(column, SETUP_NAME);
      values[column] = res && res.status === 200 && Array.isArray(body) ? body.map((v) => v.value).filter((v) => typeof v === 'string' && v) : [];
      if (!values[column].length) console.warn(`Filter column ${column} returned no values; its case will make no calls.`);
    }
  });

  let totalPages = 1;
  group('setup: pagination (first 2 + last 2 pages)', () => {
    const first = listUsers({ page: 1, pageSize: S.pageSize, name: SETUP_NAME });
    if (!first.res || first.res.status !== 200 || !first.body) exec.test.abort(`Users list failed in setup (HTTP ${first.res ? first.res.status : 'n/a'}).`);
    totalPages = first.body.totalPages || 1;
    const matching = matchingOf(first.body);

    const pages = [...new Set([1, 2, totalPages - 1, totalPages].filter((p) => p >= 1 && p <= totalPages))];
    const ids = [];
    let countsOk = true;
    for (const page of pages) {
      const { res, body } = page === 1 ? first : listUsers({ page, pageSize: S.pageSize, name: SETUP_NAME });
      const rows = rowsOf(body) || [];
      if (!res || res.status !== 200 || rows.length !== expectedRows(body, page)) countsOk = false;
      ids.push(...rows.map((r) => r.publicId));
    }
    const after = listUsers({ page: totalPages + 1, pageSize: S.pageSize, name: SETUP_NAME });

    check(first.res, {
      'setup: first 2 + last 2 pages have the right row counts': () => countsOk,
      'setup: no user appears on two pages': () => new Set(ids).size === ids.length,
      'setup: page after the last is empty': () => rowsOf(after.body) !== null && rowsOf(after.body).length === 0,
    });
    console.log(`Users in ${organization.name}: ${matching} total, ${totalPages} pages of ${S.pageSize}; verified pages ${pages.join(', ')} and ${totalPages + 1} (empty).`);
  });

  console.log(`Running ${CASES.length} cases x ${S.callsPerCase} calls = ${CASES.length * S.callsPerCase} calls with ${S.vus} VUs.`);
  return { totalPages, values };
}

export default function (data) {
  CASES[exec.scenario.iterationInTest % CASES.length].run(data);
  const { min, max } = S.thinkTime;
  if (max > 0) sleep(min + Math.random() * (max - min));
}

const JOURNEY = {
  summary:
    `Read-only test of the users list in the test organization. Setup verifies pagination once, then ${S.vus} virtual users ` +
    `make ${S.callsPerCase} calls for each of the ${CASES.length} cases below (${S.callsPerCase * CASES.length} calls), in round-robin order, ` +
    'so each case gets its own response-time row in the per-endpoint table.',
  steps: [
    {
      when: 'Once, before the test (setup)',
      request: 'GET /api/v1/organizations/{id}, GET /users/filter-values (8 columns), GET /users (pages 1, 2, last-1, last, last+1)',
      purpose: 'Check the organization is LIVE, load filter values, and verify pagination: right row counts, no duplicates, empty page after the last',
      checks: 'see "setup:" checks',
    },
    ...CASES.map((c) => ({ when: c.name, request: c.request, purpose: c.purpose, checks: c.checks })),
  ],
};

export const handleSummary = buildSummary('users-list', {
  options,
  journey: JOURNEY,
  profile: { name: S.name, file: S.file, description: S.description },
});
