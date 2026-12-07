// Stress test: push beyond normal load to find degradation points.
import { defaultThresholds } from '../lib/config.js';
import { userJourney } from '../lib/scenario.js';
import { buildSummary } from '../lib/summary.js';

const TARGET_VUS = Number(__ENV.TARGET_VUS || 100);

export const options = {
  stages: [
    { duration: '2m', target: Math.round(TARGET_VUS * 0.5) },
    { duration: '3m', target: Math.round(TARGET_VUS * 0.5) },
    { duration: '2m', target: TARGET_VUS },
    { duration: '3m', target: TARGET_VUS },
    { duration: '2m', target: 0 },
  ],
  thresholds: {
    ...defaultThresholds,
    http_req_duration: ['p(95)<1500'], // relaxed under stress
  },
};

export default userJourney;
export const handleSummary = buildSummary('stress');
