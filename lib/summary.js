// Writes an end-of-test summary to stdout and a JSON file under results/.
import { textSummary } from 'https://jslib.k6.io/k6-summary/0.1.0/index.js';

export function buildSummary(testName) {
  return (data) => {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    return {
      stdout: textSummary(data, { indent: ' ', enableColors: true }),
      [`results/${testName}-${stamp}.json`]: JSON.stringify(data, null, 2),
    };
  };
}
