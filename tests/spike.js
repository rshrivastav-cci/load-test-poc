// Spike test: sudden, short burst of traffic.
// Load shape (VUs, durations) and think time come from load-profiles.json, profile "spike".
import { defaultThresholds, withReporting } from '../lib/config.js';
import { loadProfile } from '../lib/profiles.js';
import { userJourney, describeJourney, setupJourney } from '../lib/scenario.js';
import { buildSummary } from '../lib/summary.js';

const profile = loadProfile('spike');

export const options = withReporting({
  ...profile.shape,
  thresholds: {
    http_req_failed: defaultThresholds.http_req_failed,
    http_req_duration: ['p(95)<2000'],
  },
});

export const setup = setupJourney;
export default userJourney(profile.thinkTime);
export const handleSummary = buildSummary('spike', { options, journey: describeJourney(profile.thinkTime), profile });
