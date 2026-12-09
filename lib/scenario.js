// The user journey exercised by smoke/load/stress/spike/soak tests.
// Every VU works inside one organization (ORGANIZATION_ID, default OrgFlow9; see lib/config.js),
// so the organization APIs are only called once per test, in setup(), not on every iteration.
import { group, sleep } from 'k6';
import { getActiveUsers, getHierarchyNodes, getLearningTopics, requireLiveOrganization } from './api.js';
import { warnObsoleteEnv } from './profiles.js';

const fmtSeconds = (v) => `${Number(v.toFixed(2))} s`;
const describeThink = ({ min, max }) =>
  min === max ? `Think time: wait ${fmtSeconds(min)}, like a real user` : `Think time: wait ${fmtSeconds(min)}–${fmtSeconds(max)} at random, like a real user`;

// Plain-language description of userJourney(), shown in the HTML report's "What was tested"
// section. Keep it in sync when you change userJourney() or setupJourney().
export const describeJourney = (thinkTime) => ({
  summary:
    'Before the test, the organization is checked once. Then each virtual user logs in once and repeatedly ' +
    'browses the organization: users list, hierarchy and learning library. All calls are read-only.',
  steps: [
    {
      when: 'Once, before the test (setup)',
      request: 'GET /api/v1/organizations/{ORGANIZATION_ID}',
      purpose: 'Check the test organization exists and is LIVE; stop the test otherwise (setup logs in separately for this)',
      checks: 'status 200; publicId matches',
    },
    {
      when: 'First iteration only',
      request: 'POST /api/v1/auth/login',
      purpose: 'Log in with the .env account; the token is reused (re-login once if a call returns 401)',
      checks: 'status 200; accessToken, refreshToken and mustChangePassword returned',
    },
    {
      when: 'Every iteration',
      request: 'GET /api/v1/users?filter[]=STATUS:ACTIVE&page=1&pageSize=25',
      purpose: 'Open the active users list (first page)',
      checks: 'status 200; rows array; rows ≤ pageSize; page matches',
    },
    {
      when: 'Every iteration',
      request: 'GET /api/v1/hierarchy-nodes',
      purpose: 'Load the top level of the organization hierarchy and pick a random node',
      checks: 'status 200; response is an array',
    },
    {
      when: 'Every iteration (if a node was found)',
      request: 'GET /api/v1/hierarchy-nodes?parentPublicId={node}',
      purpose: 'Expand that node to load its children',
      checks: 'status 200; array; every child has the requested parent',
    },
    {
      when: 'Every iteration',
      request: 'GET /api/v1/learning-library/topics?page=1&pageSize=10',
      purpose: 'Open the learning library (first page of topics)',
      checks: 'status 200; items array; items ≤ pageSize; page matches',
    },
    {
      when: 'Every iteration',
      request: '(no request)',
      purpose: describeThink(thinkTime),
      checks: '',
    },
  ],
});

// Export as `setup` from a test: verifies the organization once before any VU starts.
export function setupJourney() {
  warnObsoleteEnv();
  return { organization: requireLiveOrganization() };
}

function pickRandomNodeId(res) {
  if (!res || res.status !== 200) return null;
  try {
    const nodes = res.json();
    return Array.isArray(nodes) && nodes.length ? nodes[Math.floor(Math.random() * nodes.length)].publicId : null;
  } catch (_) {
    return null;
  }
}

// Returns the per-iteration function; thinkTime = { min, max } in seconds (from load-profiles.json).
export const userJourney = (thinkTime) => () => {
  group('users list', () => {
    getActiveUsers(1, 25);
  });

  group('hierarchy', () => {
    const nodeId = pickRandomNodeId(getHierarchyNodes());
    if (nodeId) getHierarchyNodes(nodeId);
  });

  group('learning library', () => {
    getLearningTopics(1, 10);
  });

  sleep(thinkTime.min + Math.random() * (thinkTime.max - thinkTime.min));
};
