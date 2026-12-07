// Load test: typical expected traffic, sustained.
import { defaultThresholds } from '../lib/config.js';
import { userJourney } from '../lib/scenario.js';
import { buildSummary } from '../lib/summary.js';

const TARGET_VUS = Number(__ENV.TARGET_VUS || 20);

export const options = {
  stages: [
    { duration: '2m', target: TARGET_VUS }, // ramp up
    { duration: '5m', target: TARGET_VUS }, // steady state
    { duration: '1m', target: 0 }, // ramp down
  ],
  thresholds: defaultThresholds,
};

export default userJourney;
export const handleSummary = buildSummary('load');
