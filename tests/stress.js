// Stress test: push beyond normal load to find degradation points.
// Load shape (VUs, durations) and think time come from load-profiles.json, profile "stress".
import { defaultThresholds, withReporting } from '../lib/config.js';
import { loadProfile } from '../lib/profiles.js';
import { userJourney, describeJourney, setupJourney } from '../lib/scenario.js';
import { buildSummary } from '../lib/summary.js';

const profile = loadProfile('stress');

export const options = withReporting({
  ...profile.shape,
  thresholds: {
    ...defaultThresholds,
    http_req_duration: ['p(95)<1500'], // relaxed under stress
  },
});

export const setup = setupJourney;
export default userJourney(profile.thinkTime);
export const handleSummary = buildSummary('stress', { options, journey: describeJourney(profile.thinkTime), profile });
