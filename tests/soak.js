// Soak test: moderate load over a long period to surface leaks and drift.
// Load shape (VUs, durations) and think time come from load-profiles.json, profile "soak".
import { defaultThresholds, withReporting } from '../lib/config.js';
import { loadProfile } from '../lib/profiles.js';
import { userJourney, describeJourney, setupJourney } from '../lib/scenario.js';
import { buildSummary } from '../lib/summary.js';

const profile = loadProfile('soak');

export const options = withReporting({
  ...profile.shape,
  thresholds: defaultThresholds,
});

export const setup = setupJourney;
export default userJourney(profile.thinkTime);
export const handleSummary = buildSummary('soak', { options, journey: describeJourney(profile.thinkTime), profile });
