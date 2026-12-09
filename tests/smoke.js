// Smoke test: minimal load to verify the script and system work at all.
// Load shape (VUs, durations) and think time come from load-profiles.json, profile "smoke".
import { defaultThresholds, withReporting } from '../lib/config.js';
import { loadProfile } from '../lib/profiles.js';
import { userJourney, describeJourney, setupJourney } from '../lib/scenario.js';
import { buildSummary } from '../lib/summary.js';

const profile = loadProfile('smoke');

export const options = withReporting({
  ...profile.shape,
  thresholds: defaultThresholds,
});

export const setup = setupJourney;
export default userJourney(profile.thinkTime);
export const handleSummary = buildSummary('smoke', { options, journey: describeJourney(profile.thinkTime), profile });
