// Creates USER_COUNT users (default 10) in the test organization (ORGANIZATION_ID, default
// OrgFlow9; see lib/config.js). No organization is created.
// WARNING: writes real data to the target environment.
//
//   ./run.sh org-users
//   ./run.sh org-users -e USER_COUNT=25 -e USER_ROLE='Node Admin'
//   ./run.sh org-users -e ORG_NODE_PUBLIC_ID=<id>   # hierarchy node to add users to
//                                                   # (default: first top-level node)
import { withReporting } from '../lib/config.js';
import exec from 'k6/execution';
import { sleep } from 'k6';
import { createUser, getHierarchyNodes, requireLiveOrganization } from '../lib/api.js';
import { newRunId, buildUser } from '../lib/data.js';
import { buildSummary } from '../lib/summary.js';

const USER_COUNT = Number(__ENV.USER_COUNT || 10);

export const options = withReporting({
  scenarios: {
    create_users: {
      executor: 'shared-iterations',
      vus: 1,
      iterations: USER_COUNT,
      maxDuration: '5m',
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    'http_req_duration{name:POST /users}': ['p(95)<2000'],
    checks: ['rate==1'],
  },
});

// Picks the node new users are attached to: ORG_NODE_PUBLIC_ID, else the first top-level node.
function resolveNode() {
  if (__ENV.ORG_NODE_PUBLIC_ID) return { publicId: __ENV.ORG_NODE_PUBLIC_ID, name: '(from ORG_NODE_PUBLIC_ID)' };
  const res = getHierarchyNodes();
  let nodes = [];
  try {
    nodes = res && res.status === 200 ? res.json() : [];
  } catch (_) {
    // non-JSON body
  }
  return Array.isArray(nodes) && nodes.length ? nodes[0] : null;
}

export function setup() {
  const organization = requireLiveOrganization();
  const node = resolveNode();
  if (!node) exec.test.abort('No hierarchy node found to add users to; set ORG_NODE_PUBLIC_ID.');
  const runId = newRunId();
  console.log(`Adding ${USER_COUNT} users to "${organization.name}", node "${node.name}" (${node.publicId}), run ${runId}`);
  return { runId, nodePublicId: node.publicId };
}

export default function ({ runId, nodePublicId }) {
  const n = exec.scenario.iterationInTest + 1;
  const res = createUser(buildUser(runId, n, nodePublicId, __ENV.USER_ROLE || ''));
  if (res && res.status === 403) {
    exec.test.abort('User creation forbidden (403); stopping instead of retrying the remaining users.');
  }
  sleep(0.5);
}

export function teardown({ runId }) {
  console.log(`Run ${runId} done. Test users are named "lt${runId}NNN" (employeeId "LT${runId}NNN") for cleanup.`);
}

const JOURNEY = {
  summary: `Adds ${USER_COUNT} users to the test organization, one at a time. Writes real data; no organization is created.`,
  steps: [
    {
      when: 'Once, before the test (setup)',
      request: 'GET /api/v1/organizations/{ORGANIZATION_ID}',
      purpose: 'Check the test organization exists and is LIVE; stop the test otherwise',
      checks: 'status 200; publicId matches',
    },
    {
      when: 'Once, before the test (setup), unless ORG_NODE_PUBLIC_ID is set',
      request: 'GET /api/v1/hierarchy-nodes',
      purpose: 'Pick the first top-level hierarchy node to add the users to',
      checks: 'status 200; response is an array',
    },
    {
      when: 'Once in setup, and once on the VU\'s first iteration',
      request: 'POST /api/v1/auth/login',
      purpose: 'Log in with the .env account (setup and the VU each keep their own token)',
      checks: 'status 200; tokens returned',
    },
    {
      when: 'Every iteration',
      request: 'POST /api/v1/users',
      purpose: 'Create one "LT" test user in the chosen node (unique username and employeeId)',
      checks: 'status 2xx; test stops on 403',
    },
    { when: 'Every iteration', request: '(no request)', purpose: 'Wait 0.5 s', checks: '' },
  ],
};

export const handleSummary = buildSummary('org-users', { options, journey: JOURNEY });
