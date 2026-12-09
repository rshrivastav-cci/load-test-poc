// End-of-test output, written however k6 is started (run.sh, plain `k6 run`, Docker, CI):
//   - coloured text summary on stdout
//   - results/<test>-<timestamp>-report.html  (per-endpoint HTML report)
//   - results/<test>-<timestamp>.json         (raw summary data)
import { textSummary } from 'https://jslib.k6.io/k6-summary/0.1.0/index.js';
import { BASE_URL } from './config.js';
import { htmlReport } from './report.js';

// Drops per-endpoint metrics for endpoints the test never called, to keep the console readable.
function withoutUnusedEndpoints(data) {
  const unused = new Set();
  for (const [key, m] of Object.entries(data.metrics)) {
    const match = key.match(/^http_reqs\{name:(.*)\}$/);
    if (match && !(m.values && m.values.count)) unused.add(match[1]);
  }
  const metrics = {};
  for (const [key, m] of Object.entries(data.metrics)) {
    const match = key.match(/\{name:(.*)\}$/);
    if (!(match && unused.has(match[1]))) metrics[key] = m;
  }
  return { ...data, metrics };
}

// meta (optional): { options, journey, profile } — the test's k6 options (for the load profile),
// a journey description ({ summary, steps[] }, see describeJourney in lib/scenario.js) and the
// profile from lib/profiles.js (name, file, description) for the report.
export function buildSummary(testName, meta = {}) {
  // Snapshot options now (script init): k6 later replaces parts of the exported object with
  // its own internal types, which don't serialise into a readable load profile.
  const reportMeta = { ...meta, options: meta.options ? JSON.parse(JSON.stringify(meta.options)) : undefined };
  return (data) => {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const base = `results/${testName}-${stamp}`;
    console.log(`Report: ${base}-report.html`);
    return {
      stdout: textSummary(withoutUnusedEndpoints(data), { indent: ' ', enableColors: true }),
      [`${base}-report.html`]: htmlReport(data, testName, BASE_URL, reportMeta),
      [`${base}.json`]: JSON.stringify(data, null, 2),
    };
  };
}
