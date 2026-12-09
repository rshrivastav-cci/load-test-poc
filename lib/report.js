// Self-contained HTML report built from k6's end-of-test summary data.
// No external scripts, fonts or styles, so it opens offline and is safe to share.
// It never includes credentials or tokens; only metric names, endpoint names and numbers.
import { TRACKING_EXPRS } from './config.js';

const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const fmtMs = (v) => (v === undefined || v === null || isNaN(v) ? '–' : v >= 1000 ? `${(v / 1000).toFixed(2)} s` : `${v.toFixed(0)} ms`);
const fmtPct = (v) => (v === undefined || isNaN(v) ? '–' : `${(v * 100).toFixed(2)}%`);
const fmtNum = (v, d = 0) => (v === undefined || isNaN(v) ? '–' : Number(v).toFixed(d));
const fmtBytes = (v) => {
  if (!v) return '0 B';
  const u = ['B', 'kB', 'MB', 'GB'];
  const i = Math.min(u.length - 1, Math.floor(Math.log(v) / Math.log(1000)));
  return `${(v / 1000 ** i).toFixed(1)} ${u[i]}`;
};
const fmtDuration = (ms) => {
  const s = Math.round(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return [h ? `${h}h` : '', m ? `${m}m` : '', `${s % 60}s`].filter(Boolean).join(' ');
};

const val = (data, key, stat) => {
  const m = data.metrics[key];
  return m && m.values ? m.values[stat] : undefined;
};

function endpointRows(data) {
  const rows = [];
  for (const key of Object.keys(data.metrics)) {
    const match = key.match(/^http_req_duration\{name:(.*)\}$/);
    if (!match) continue;
    const name = match[1];
    const count = val(data, `http_reqs{name:${name}}`, 'count') ?? val(data, key, 'count') ?? 0;
    if (!count) continue; // endpoint not called in this test
    rows.push({
      name,
      count,
      rate: val(data, `http_reqs{name:${name}}`, 'rate'),
      failed: val(data, `http_req_failed{name:${name}}`, 'rate'),
      avg: val(data, key, 'avg'),
      med: val(data, key, 'med'),
      p90: val(data, key, 'p(90)'),
      p95: val(data, key, 'p(95)'),
      p99: val(data, key, 'p(99)'),
      max: val(data, key, 'max'),
    });
  }
  return rows.sort((a, b) => a.name.localeCompare(b.name));
}

function thresholdRows(data) {
  const rows = [];
  for (const [metric, m] of Object.entries(data.metrics)) {
    if (!m.thresholds) continue;
    for (const [expr, t] of Object.entries(m.thresholds)) {
      if (TRACKING_EXPRS.includes(expr)) continue;
      rows.push({ metric, expr, ok: t.ok });
    }
  }
  return rows;
}

function checkRows(group, path = []) {
  const list = (x) => (Array.isArray(x) ? x : Object.values(x || {}));
  const here = group.name ? [...path, group.name] : path;
  const rows = list(group.checks).map((c) => ({ group: here.join(' › ') || '(top level)', name: c.name, passes: c.passes, fails: c.fails }));
  for (const g of list(group.groups)) rows.push(...checkRows(g, here));
  return rows;
}

// Turns the test's k6 options into readable load-profile rows.
function loadProfileRows(options) {
  if (!options) return [];
  if (Array.isArray(options.stages) && options.stages.length) {
    let prev = 0;
    return options.stages.map((s, i) => {
      const prevTarget = prev;
      const action = s.target > prev ? `Ramp up to ${s.target} VUs` : s.target < prev ? `Ramp down to ${s.target} VUs` : `Hold ${s.target} VUs`;
      prev = s.target;
      return { phase: `Stage ${i + 1}`, detail: `${action} ${s.target === prevTarget ? 'for' : 'over'} ${s.duration}` };
    });
  }
  if (options.scenarios) {
    return Object.entries(options.scenarios).map(([name, s]) => ({
      phase: name,
      detail: [
        s.executor,
        s.vus !== undefined ? `${s.vus} VU${s.vus === 1 ? '' : 's'}` : '',
        s.iterations !== undefined ? `${s.iterations} iteration${s.iterations === 1 ? '' : 's'}` : '',
        s.duration ? `for ${s.duration}` : '',
        s.maxDuration ? `max ${s.maxDuration}` : '',
      ]
        .filter(Boolean)
        .join(', '),
    }));
  }
  if (options.vus || options.duration) {
    return [{ phase: 'Constant', detail: `${options.vus || 1} VUs for ${options.duration || '?'}` }];
  }
  return [];
}

function whatWasTested(meta) {
  const profile = loadProfileRows(meta.options);
  const journey = meta.journey;
  if (!profile.length && !journey) return '';
  return `<h2>What was tested</h2>
  ${journey && journey.summary ? `<p>${esc(journey.summary)}</p>` : ''}
  ${
    profile.length
      ? `<h3>Load profile${meta.profile ? `: <code>${esc(meta.profile.name)}</code> from <code>${esc(meta.profile.file)}</code>` : ''}</h3>
  ${meta.profile && meta.profile.description ? `<p class="note">${esc(meta.profile.description)}</p>` : ''}<table><tr><th class="l">Phase</th><th class="l">Virtual users (VUs)</th></tr>
  ${profile.map((p) => `<tr><td>${esc(p.phase)}</td><td class="l">${esc(p.detail)}</td></tr>`).join('')}
  </table><p class="note">A virtual user (VU) runs the steps below in a loop, one iteration after another, for as long as the phase lasts.</p>`
      : ''
  }
  ${
    journey && journey.steps && journey.steps.length
      ? `<h3>Steps each virtual user performs</h3><table><tr><th>#</th><th class="l">When</th><th class="l">API request</th><th class="l">What it does</th><th class="l">Checks</th></tr>
  ${journey.steps
    .map(
      (s, i) => `<tr><td>${i + 1}</td><td class="l">${esc(s.when || '')}</td><td class="l"><code>${esc(s.request || '')}</code></td>
  <td class="l wrap">${esc(s.purpose || '')}</td><td class="l wrap">${esc(s.checks || '')}</td></tr>`,
    )
    .join('')}
  </table>`
      : ''
  }`;
}

const CSS = `
body{font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;margin:0;background:#f6f7f9;color:#1d2330}
header{background:#1d2330;color:#fff;padding:20px 32px}
header h1{margin:0 0 4px;font-size:22px}header p{margin:0;opacity:.8;font-size:14px}
main{padding:24px 32px;max-width:1300px}
h2{font-size:17px;margin:28px 0 10px}
h3{font-size:14px;margin:18px 0 8px;color:#3a4252}
td.wrap{white-space:normal}
code{font-family:ui-monospace,Consolas,monospace;font-size:13px}
.badge{display:inline-block;padding:3px 12px;border-radius:12px;font-weight:600;font-size:13px;margin-left:10px;vertical-align:middle}
.pass{background:#d9f2e3;color:#0f6b35}.fail{background:#fbdcdc;color:#a11b1b}
.tiles{display:flex;flex-wrap:wrap;gap:12px}
.tile{background:#fff;border:1px solid #e3e6eb;border-radius:8px;padding:12px 16px;min-width:150px}
.tile .v{font-size:20px;font-weight:600}.tile .l{font-size:12px;color:#5b6475;margin-top:2px}
table{border-collapse:collapse;width:100%;background:#fff;border:1px solid #e3e6eb;border-radius:8px;overflow:hidden;font-size:14px}
th,td{padding:8px 12px;text-align:right;border-bottom:1px solid #eef0f3;white-space:nowrap}
th{background:#f0f2f5;font-weight:600;color:#3a4252}
td:first-child,th:first-child,td.l,th.l{text-align:left}
tr.bad td{background:#fff3f3}
.ok{color:#0f6b35;font-weight:600}.no{color:#a11b1b;font-weight:600}
.note{font-size:12px;color:#5b6475;margin-top:6px}
`;

export function htmlReport(data, testName, baseUrl, meta = {}) {
  const passed = thresholdRows(data).every((t) => t.ok);
  const durationMs = (data.state && data.state.testRunDurationMs) || 0;
  const endedAt = new Date();
  const startedAt = new Date(endedAt.getTime() - durationMs);

  const endpoints = endpointRows(data);
  const thresholds = thresholdRows(data);
  const checks = checkRows(data.root_group || {});

  const tiles = [
    [fmtNum(val(data, 'http_reqs', 'count')), 'Total requests'],
    [`${fmtNum(val(data, 'http_reqs', 'rate'), 1)}/s`, 'Throughput'],
    [fmtPct(val(data, 'http_req_failed', 'rate')), 'Failed requests'],
    [fmtMs(val(data, 'http_req_duration', 'avg')), 'Avg response'],
    [fmtMs(val(data, 'http_req_duration', 'p(95)')), 'p95 response'],
    [fmtPct(val(data, 'checks', 'rate')), 'Checks passed'],
    [fmtNum(val(data, 'vus_max', 'max') ?? val(data, 'vus_max', 'value')), 'Max VUs'],
    [fmtNum(val(data, 'iterations', 'count')), 'Iterations'],
    [fmtBytes(val(data, 'data_received', 'count')), 'Data received'],
  ];

  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>k6 report: ${esc(testName)} ${esc(endedAt.toISOString())}</title><style>${CSS}</style></head>
<body>
<header>
  <h1>k6 load test report: ${esc(testName)} <span class="badge ${passed ? 'pass' : 'fail'}">${passed ? 'PASSED' : 'FAILED'}</span></h1>
  <p>Target: ${esc(baseUrl)} &nbsp;·&nbsp; Started: ${esc(startedAt.toISOString())} &nbsp;·&nbsp; Duration: ${esc(fmtDuration(durationMs))}</p>
</header>
<main>
  ${whatWasTested(meta)}

  <h2>Overview</h2>
  <div class="tiles">${tiles.map(([v, l]) => `<div class="tile"><div class="v">${esc(v)}</div><div class="l">${esc(l)}</div></div>`).join('')}</div>

  <h2>Per API endpoint</h2>
  ${
    endpoints.length
      ? `<table><tr><th>Endpoint</th><th>Requests</th><th>Req/s</th><th>Failed</th><th>Avg</th><th>Median</th><th>p90</th><th>p95</th><th>p99</th><th>Max</th></tr>
  ${endpoints
    .map(
      (e) => `<tr class="${e.failed > 0 ? 'bad' : ''}"><td>${esc(e.name)}</td><td>${fmtNum(e.count)}</td><td>${fmtNum(e.rate, 2)}</td>
  <td class="${e.failed > 0 ? 'no' : 'ok'}">${fmtPct(e.failed)}</td><td>${fmtMs(e.avg)}</td><td>${fmtMs(e.med)}</td><td>${fmtMs(e.p90)}</td>
  <td>${fmtMs(e.p95)}</td><td>${fmtMs(e.p99)}</td><td>${fmtMs(e.max)}</td></tr>`,
    )
    .join('')}
  </table><p class="note">Failed = HTTP 4xx/5xx or network error. Response times are full request durations (send + wait + receive).</p>`
      : '<p class="note">No per-endpoint data. Is the endpoint listed in ENDPOINTS in lib/config.js?</p>'
  }

  <h2>Thresholds</h2>
  ${
    thresholds.length
      ? `<table><tr><th class="l">Metric</th><th class="l">Condition</th><th>Result</th></tr>
  ${thresholds.map((t) => `<tr class="${t.ok ? '' : 'bad'}"><td>${esc(t.metric)}</td><td class="l">${esc(t.expr)}</td><td class="${t.ok ? 'ok' : 'no'}">${t.ok ? '✓ pass' : '✗ fail'}</td></tr>`).join('')}
  </table>`
      : '<p class="note">No thresholds defined.</p>'
  }

  <h2>Checks</h2>
  ${
    checks.length
      ? `<table><tr><th class="l">Group</th><th class="l">Check</th><th>Passed</th><th>Failed</th><th>Pass rate</th></tr>
  ${checks
    .map((c) => {
      const total = c.passes + c.fails;
      return `<tr class="${c.fails ? 'bad' : ''}"><td>${esc(c.group)}</td><td class="l">${esc(c.name)}</td><td>${c.passes}</td>
  <td class="${c.fails ? 'no' : ''}">${c.fails}</td><td class="${c.fails ? 'no' : 'ok'}">${total ? fmtPct(c.passes / total) : '–'}</td></tr>`;
    })
    .join('')}
  </table>`
      : '<p class="note">No checks recorded.</p>'
  }
</main></body></html>`;
}
