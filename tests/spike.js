// Spike test: sudden, short burst of traffic.
import { defaultThresholds } from '../lib/config.js';
import { userJourney } from '../lib/scenario.js';
import { buildSummary } from '../lib/summary.js';

const TARGET_VUS = Number(__ENV.TARGET_VUS || 200);

export const options = {
  stages: [
    { duration: '30s', target: TARGET_VUS }, // spike
    { duration: '1m', target: TARGET_VUS },
    { duration: '30s', target: 0 }, // recover
  ],
  thresholds: {
    http_req_failed: defaultThresholds.http_req_failed,
    http_req_duration: ['p(95)<2000'],
  },
};

export default userJourney;
export const handleSummary = buildSummary('spike');
