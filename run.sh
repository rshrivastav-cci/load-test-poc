#!/usr/bin/env bash
# Usage: ./run.sh <smoke|load|stress|spike|soak|login|users-list|org-users> [extra k6 args]
# Clears results/ first (KEEP_RESULTS=true to skip). Loads .env if present. Uses local k6, or falls back to the grafana/k6 Docker image.
set -euo pipefail

cd "$(dirname "$0")"

TEST="${1:-smoke}"
shift || true
SCRIPT="tests/${TEST}.js"

if [[ ! -f "$SCRIPT" ]]; then
  echo "Unknown test '$TEST'. Available: $(ls tests | sed 's/\.js$//' | tr '\n' ' ')" >&2
  exit 1
fi

mkdir -p results

if [[ -f .env ]]; then
  set -a
  # shellcheck disable=SC1091
  source .env
  set +a
fi

# Start every run with an empty results/ folder, so the files there are always from the latest run.
# Set KEEP_RESULTS=true to keep earlier results (e.g. to compare runs).
if [[ "${KEEP_RESULTS:-false}" != "true" ]]; then
  removed=$(find results -mindepth 1 -maxdepth 1 ! -name .gitkeep | wc -l)
  find results -mindepth 1 -maxdepth 1 ! -name .gitkeep -exec rm -rf {} +
  echo "Cleared ${removed} item(s) from results/ (KEEP_RESULTS=true to keep them)"
fi

# The per-endpoint HTML report (<test>-<timestamp>-report.html) is always written by the
# test itself (lib/summary.js). On top of that, export k6's built-in web dashboard
# (time-series charts) as <test>-<timestamp>-dashboard.html. Set DASHBOARD=false to skip it.
if [[ "${DASHBOARD:-${HTML_REPORT:-true}}" == "true" ]]; then
  export K6_WEB_DASHBOARD=true
  export K6_WEB_DASHBOARD_OPEN=false
  # Short aggregation window so brief runs (e.g. smoke) still produce charts.
  export K6_WEB_DASHBOARD_PERIOD="${K6_WEB_DASHBOARD_PERIOD:-2s}"
  export K6_WEB_DASHBOARD_EXPORT="results/${TEST}-$(date -u +%Y-%m-%dT%H-%M-%SZ)-dashboard.html"
  echo "Dashboard (charts) will be written to ${K6_WEB_DASHBOARD_EXPORT}"
  echo "Live dashboard while running: http://localhost:${K6_WEB_DASHBOARD_PORT:-5665}"
fi

if command -v k6 >/dev/null 2>&1; then
  exec k6 run "$SCRIPT" "$@"
elif command -v docker >/dev/null 2>&1; then
  ENV_ARGS=()
  [[ -f .env ]] && ENV_ARGS=(--env-file .env)
  for v in K6_WEB_DASHBOARD K6_WEB_DASHBOARD_OPEN K6_WEB_DASHBOARD_PERIOD K6_WEB_DASHBOARD_EXPORT; do
    [[ -n "${!v:-}" ]] && ENV_ARGS+=(-e "$v=${!v}")
  done
  exec docker run --rm -i \
    -p "${K6_WEB_DASHBOARD_PORT:-5665}:5665" \
    --user "$(id -u):$(id -g)" \
    "${ENV_ARGS[@]}" \
    -v "$PWD:/scripts" -w /scripts \
    grafana/k6:latest run "$SCRIPT" "$@"
else
  echo "Neither k6 nor docker found. Install k6: https://grafana.com/docs/k6/latest/set-up/install-k6/" >&2
  exit 1
fi
