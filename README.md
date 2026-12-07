# load-test-poc

Load testing with [k6](https://grafana.com/docs/k6/latest/).

## Layout

| Path | Purpose |
|------|---------|
| `tests/` | One entry script per test type: `smoke`, `load`, `stress`, `spike`, `soak` |
| `lib/config.js` | Env-driven config (`BASE_URL`, auth, shared thresholds) |
| `lib/scenario.js` | The user journey all tests run — **edit this for your system** |
| `lib/summary.js` | Prints summary and writes JSON to `results/` |
| `results/` | Test output (git-ignored) |
| `run.sh` | Runner: loads `.env`, uses local k6 or Docker |

## Setup

Install k6 (Ubuntu/WSL):

```bash
sudo gpg -k
sudo gpg --no-default-keyring --keyring /usr/share/keyrings/k6-archive-keyring.gpg \
  --keyserver hkp://keyserver.ubuntu.com:80 --recv-keys C5AD17C747E3415A3642D57D77C6C491D6AC1D69
echo "deb [signed-by=/usr/share/keyrings/k6-archive-keyring.gpg] https://dl.k6.io/deb stable main" \
  | sudo tee /etc/apt/sources.list.d/k6.list
sudo apt-get update && sudo apt-get install k6
```

Or skip installing — `run.sh` falls back to the `grafana/k6` Docker image.

```bash
cp .env.example .env   # then set BASE_URL etc.
chmod +x run.sh
```

## Running

```bash
./run.sh smoke                     # always run this first
./run.sh load
./run.sh stress -e TARGET_VUS=300  # extra args go straight to k6
./run.sh soak -e SOAK_DURATION=4h
```

Or directly: `k6 run -e BASE_URL=https://example.com tests/load.js`

## Test types

| Test | Shape | Goal |
|------|-------|------|
| smoke | 1 VU, 30s | Script and system sanity check |
| load | ramp → hold `TARGET_VUS` (default 20) | Behaviour under expected traffic |
| stress | 50% → 100% of `TARGET_VUS` (default 100) | Find degradation point |
| spike | jump to `TARGET_VUS` (default 200) in 30s | Burst handling and recovery |
| soak | hold `TARGET_VUS` for `SOAK_DURATION` (default 1h) | Leaks, drift over time |

Thresholds (`lib/config.js`): error rate < 1%, p95 < 500 ms, p99 < 1 s, checks > 99%. A failed threshold makes k6 exit non-zero, so this works in CI.

## Notes

- The default target is Grafana's public demo app (QuickPizza), intended for k6 practice. **Only load test systems you own or are authorised to test.**
- Keep tokens in `.env`, never in scripts.
