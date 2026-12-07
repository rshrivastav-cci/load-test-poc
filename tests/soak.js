// Soak test: moderate load over a long period to surface leaks and drift.
import { defaultThresholds } from '../lib/config.js';
import { userJourney } from '../lib/scenario.js';
import { buildSummary } from '../lib/summary.js';

const TARGET_VUS = Number(__ENV.TARGET_VUS || 20);
const SOAK_DURATION = __ENV.SOAK_DURATION || '1h';

export const options = {
  stages: [
    { duration: '5m', target: TARGET_VUS },
    { duration: SOAK_DURATION, target: TARGET_VUS },
    { duration: '5m', target: 0 },
  ],
  thresholds: defaultThresholds,
};

export default userJourney;
export const handleSummary = buildSummary('soak');
