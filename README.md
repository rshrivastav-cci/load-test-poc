# load-test-poc

Load tests for the Workforge Shift API, written with [k6](https://grafana.com/docs/k6/latest/).

The API endpoints in use, and their status, are listed in [API.md](API.md).

## What gets tested

All tests work inside one organization: **OrgFlow9** by default (`ORGANIZATION_ID`). It is sent as the `x-organization-id` header, which organization-level APIs require (see [API.md](API.md#organization-context-x-organization-id)). Before a test starts, `setup()` checks once that the organization exists and is LIVE, and stops the test otherwise.

The standard tests (`smoke`, `load`, `stress`, `spike`, `soak`) all run the same read-only flow per virtual user (VU):

1. **Log in** once (`POST /auth/login`). The token is reused, with one re-login if it expires.
2. **Users list** (`GET /users?filter[]=STATUS:ACTIVE&page=1&pageSize=25`).
3. **Hierarchy:** top-level nodes (`GET /hierarchy-nodes`), then the children of a random one (`GET /hierarchy-nodes?parentPublicId=…`).
4. **Learning library** (`GET /learning-library/topics?page=1&pageSize=10`).
5. Pause for the think time (1–3 s by default, set in [load-profiles.json](load-profiles.json)), then repeat from step 2.

Every HTML report starts with a "What was tested" section listing these steps and the load profile.

## Setup

### 1. Install k6 (Ubuntu/WSL)

```bash
sudo gpg -k
sudo gpg --no-default-keyring --keyring /usr/share/keyrings/k6-archive-keyring.gpg \
  --keyserver hkp://keyserver.ubuntu.com:80 --recv-keys C5AD17C747E3415A3642D57D77C6C491D6AC1D69
echo "deb [signed-by=/usr/share/keyrings/k6-archive-keyring.gpg] https://dl.k6.io/deb stable main" \
  | sudo tee /etc/apt/sources.list.d/k6.list
sudo apt-get update && sudo apt-get install -y k6
k6 version
```

Without k6 installed, `run.sh` falls back to the `grafana/k6` Docker image. That needs your user in the `docker` group.

### 2. Configure `.env`

```bash
cp .env.example .env
chmod +x run.sh
```

| Variable | Purpose | Default |
|----------|---------|---------|
| `BASE_URL` | API base URL | `https://qaauto-api.workforgeshift.dev` |
| `LOGIN_USERNAME` | Test account username or email | (required) |
| `LOGIN_PASSWORD` | Test account password. Wrap in single quotes if it has `$`, `#`, spaces or quotes | (required) |
| `ORGANIZATION_ID` | publicId of the organization all tests work in. Must be LIVE | OrgFlow9 (`69a3bec5-8ae2-4046-a814-51bbb3f42a19`) |
| `PROFILE_FILE` | Load-shape file for smoke/load/stress/spike/soak, relative to the project root (see [Configuring load](#configuring-load-load-profilesjson)) | `load-profiles.json` |
| `LOGIN_ITERATIONS` | Number of logins in the `login` test | `10` |

`.env` is git-ignored. Never put credentials or tokens in scripts.

## Running tests

Always run `smoke` first. If it fails, the bigger tests will too.

| Command | Default load shape | Duration | Purpose |
|---------|-----------|----------|---------|
| `./run.sh smoke` | 1 VU | 30 s | Check that scripts, credentials and API all work |
| `./run.sh login` | 1 VU, 10 logins | ~15 s | Login API on its own |
| `./run.sh load` | ramp to 20 VUs, hold 5 min | ~8 min | Behaviour under expected traffic |
| `./run.sh stress` | 50, then 100 VUs | ~12 min | Find where response times degrade |
| `./run.sh spike` | jump to 200 VUs in 30 s | ~2 min | Burst handling and recovery |
| `./run.sh soak` | 20 VUs for 1 h | ~1 h 10 min | Memory leaks and slow drift |
| `./run.sh users-list` | 10 VUs, 100 calls × 16 cases | ~1 min | Users list: paging, every filter, search (see below) |

The shapes for smoke/load/stress/spike/soak come from [load-profiles.json](load-profiles.json); see below. Anything after the test name is passed straight to k6:

```bash
./run.sh load -e PROFILE_FILE=profiles/peak.json               # use a different profiles file
./run.sh login -e LOGIN_ITERATIONS=50
```

### Configuring load (`load-profiles.json`)

Each test reads its profile (VU count, durations) and the think time from [load-profiles.json](load-profiles.json). Edit the file and re-run; no code changes needed.

```json
{
  "thinkTimeSeconds": { "min": 1, "max": 3 },
  "profiles": {
    "smoke": { "vus": 1, "duration": "30s" },
    "load": {
      "description": "Expected everyday traffic",
      "stages": [
        { "duration": "2m", "target": 20 },
        { "duration": "5m", "target": 20 },
        { "duration": "1m", "target": 0 }
      ]
    }
  }
}
```

| Field | Meaning |
|-------|---------|
| `thinkTimeSeconds` | Random pause between iterations, per VU. `min` = `max` gives a fixed pause. A profile can set its own to override this |
| `vus` + `duration` | Constant load: that many VUs for that long |
| `stages` | Ramping load. Each stage moves linearly to `target` VUs over `duration`. Same target as the previous stage = hold |
| `description` | Optional; shown in the HTML report |

Use either `vus` + `duration` or `stages` in a profile, not both. Durations use k6 format: `30s`, `2m`, `1h30m`. Mistakes (bad duration, fractional VUs, missing profile, broken JSON) stop the run before any request is sent, with a message naming the field.

**Estimating request volume:** each iteration sends 4 requests (about 1.4 s in total) plus the think time. With the defaults (~3.4 s per iteration) every VU sends roughly **1.2 requests/s**, so 20 VUs ≈ 23 req/s at steady state. To reach a target rate, raise `target`/`vus` or lower the think time.

**Keeping several setups:** copy the file (e.g. `profiles/peak.json`) and select it with `-e PROFILE_FILE=profiles/peak.json`. The report shows which file and profile were used.

Avoid k6's `--vus`/`--stage`/`--duration` flags: k6 would apply them, but the report would still describe the shape from the JSON file.

### Before running stress, spike or soak

- **The QA environment is shared.** Let its owners know before heavy runs.
- **One account for every VU.** All VUs log in with the same credentials. At 100–200 VUs, rate limiting or lockouts on concurrent logins may dominate the results.
- A login rejected with 401/403 stops the whole run immediately, to avoid locking the account.

### Users list: `users-list`

Read-only. Tests the users list in the test organization in two parts:

1. **Functional check (once, in setup):** fetches the first 2 and last 2 pages and checks the row counts, that no user appears twice, and that the page after the last is empty. It also loads the values for every filter column.
2. **Load:** `vus` virtual users make `callsPerCase` calls for each of 16 cases, in round-robin order with no pause: pages 1, 2, second-to-last and last; one filter per column (`STATUS`, `ROLES`, `REGION`, `LOCATION`, `LEVEL_3`, `LEVEL_4`, `EMPLOYEE`, `EMPLOYEE_ID`) with a random value each call; three filters combined; search by employee ID; search by partial name; and `filter-values`. Every result is checked against the filter (e.g. every row really is in the requested region).

Each case has its own row (`users 01 …` to `users 16 …`) in the report's per-endpoint table. Settings are in [load-profiles.json](load-profiles.json), section `usersList`:

| Field | Meaning | Default |
|-------|---------|---------|
| `vus` | Concurrent virtual users. Raise it to find where the API chokes | `10` |
| `callsPerCase` | Calls per case. Total calls = `callsPerCase` × 16 | `100` (1,600 calls) |
| `pageSize` | Rows per page (1–100; the API caps it at 100) | `25` |
| `maxDuration` | Safety limit for the whole run | `10m` |
| `thinkTimeSeconds` | Pause after each call | `0` |

**Result (2026-12-09, 10 VUs, 1,600 calls, 29 req/s):** 0% errors, all checks passed. Every case averaged 297–311 ms with p95 322–343 ms; max 577 ms (one call). Filters and search cost no more than a plain page, so the API did not choke at this level. The organization only has 156 users, so this doesn't show how filters scale with large organizations.

### Writes real data: `org-users`

```bash
./run.sh org-users                       # adds 10 users to the test organization
./run.sh org-users -e USER_COUNT=25 -e USER_ROLE='Node Admin'
./run.sh org-users -e ORG_NODE_PUBLIC_ID=<node publicId>   # choose the hierarchy node
```

This creates real users in the test organization (OrgFlow9 by default). No organization is created. Users go into the first top-level hierarchy node (for OrgFlow9, "Asia Pacific") unless `ORG_NODE_PUBLIC_ID` is set. Test users are traceable: username `lt<runId><NNN>`, employee ID `LT<runId><NNN>`, first name "LT User". They are sent without email or phone, so no invitations go out. The run ID is printed at the end for cleanup, and the run stops at the first 403.

## Reports

**`run.sh` empties `results/` at the start of every run**, so the files there are always from the latest run. To keep earlier results (for example to compare two runs), use `KEEP_RESULTS=true ./run.sh ...`, or copy the files elsewhere first. A mistyped test name exits before anything is deleted.

Every run writes these files to `results/` (git-ignored):

| File | Created by | Contents |
|------|-----------|----------|
| `<test>-<timestamp>-report.html` | **Every run** (`run.sh`, plain `k6 run`, Docker, CI) | **Main report.** Pass/fail, overview, **a table per API endpoint** (requests, req/s, failure rate, avg/median/p90/p95/p99/max), thresholds, and every check grouped by journey step |
| `<test>-<timestamp>-dashboard.html` | `run.sh` only | k6's built-in dashboard: response time and throughput **charts over time** |
| `<test>-<timestamp>.json` | Every run | Raw end-of-test summary, useful for comparing runs |

Both HTML files are self-contained, open offline and contain no credentials or tokens.

**Adding a new API to the report:** give its request a `name` tag in [lib/api.js](lib/api.js) and add that name to `ENDPOINTS` in [lib/config.js](lib/config.js). Endpoints a test doesn't call are left out of the report.

**Opening a report from Windows:** paste this into Explorer or a browser, then pick the latest file:

```
\\wsl.localhost\Ubuntu\home\ccdeveloper\load-test-poc\results\
```

Or from the WSL terminal: `explorer.exe "$(wslpath -w results)"`

**Live dashboard:** while a test runs, open http://localhost:5665 to watch it in real time.

**Options:** `DASHBOARD=false ./run.sh ...` skips the dashboard file (the main report is always written). `K6_WEB_DASHBOARD_PERIOD=10s ./run.sh ...` gives smoother charts on long runs (the default is `2s`).

### Reading the results

| Metric | Meaning | Pass limit |
|--------|---------|------------|
| `http_req_failed` | Share of requests with HTTP 4xx/5xx or network errors | < 1% |
| `http_req_duration` p95 / p99 | 95% / 99% of requests finished within this time | < 500 ms / < 1 s |
| `checks` | Share of response checks that passed (status, body shape) | > 99% |
| `http_reqs` | Total requests and requests per second (throughput) | n/a |

If any limit is missed, k6 prints `thresholds ... have been crossed` and exits non-zero, which also works in CI. Compare response times between runs: if p95 rises sharply as VUs increase, that's the point where the API starts to struggle.

**Baseline (2026-12-07, 5 VUs, ~2 min, old organization-browsing flow):** 0% errors, p95 305 ms, average 275 ms. Most of that is network round-trip time.

**Smoke on the current flow (2026-12-08, 1 VU, 30 s):** 0% errors, average 350–375 ms per endpoint, overall p95 508 ms, so the p95 < 500 ms limit was just missed.

Limits are set in [lib/config.js](lib/config.js). Stress and spike use relaxed response-time limits.

## Project layout

| Path | Purpose |
|------|---------|
| `load-profiles.json` | **VU counts, durations and think time** for the standard tests. Edit this to change how much load is applied |
| `tests/smoke.js`, `load.js`, `stress.js`, `spike.js`, `soak.js` | Standard test types (profile name and thresholds) |
| `tests/login.js` | Login API on its own |
| `tests/org-users.js` | Create users in the test organization (writes data) |
| `tests/users-list.js` | Users list: paging check, every filter, search, under concurrent load |
| `lib/scenario.js` | The flow the standard tests run. **Edit this to change what's tested.** |
| `lib/api.js` | One helper per API endpoint, including token handling, the `x-organization-id` header and response checks |
| `lib/auth.js` | Login helper |
| `lib/profiles.js` | Reads and validates `load-profiles.json` |
| `lib/data.js` | Synthetic test data builders |
| `lib/config.js` | `BASE_URL`, `ORGANIZATION_ID`, shared thresholds, `ENDPOINTS` list and `withReporting()` (per-endpoint tracking) |
| `lib/summary.js` | End-of-test output: console summary, HTML report, JSON |
| `lib/report.js` | Builds the per-endpoint HTML report |
| `run.sh` | Runner: loads `.env`, exports the dashboard, uses k6 or Docker |
| `API.md` | API reference and open questions |

## Troubleshooting

| Problem | Fix |
|---------|-----|
| `./run.sh: Permission denied` | `chmod +x run.sh` (editing the file from Windows can drop the executable bit) |
| `LOGIN_USERNAME and LOGIN_PASSWORD must be set` | Fill them in `.env` |
| `Login rejected with HTTP 401` | Wrong credentials. Check `.env`, and the quoting of special characters in the password |
| `report generation was skipped (not enough data)` | Only the dashboard file is skipped, because the run was too short. The main `-report.html` is still written. Run for at least ~15 s to get charts |
| `k6` can't find a file under `/tmp` | The snap build of k6 can't see `/tmp`. Keep files inside the project folder |
| `permission denied ... docker.sock` | Install k6 via apt (above), or `sudo usermod -aG docker $USER` and restart WSL |
