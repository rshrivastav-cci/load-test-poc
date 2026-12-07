// Smoke test: minimal load to verify the script and system work at all.
import { defaultThresholds } from '../lib/config.js';
import { userJourney } from '../lib/scenario.js';
import { buildSummary } from '../lib/summary.js';

export const options = {
  vus: 1,
  duration: '30s',
  thresholds: defaultThresholds,
};

export default userJourney;
export const handleSummary = buildSummary('smoke');
