#!/usr/bin/env bash
# Usage: ./run.sh <smoke|load|stress|spike|soak> [extra k6 args]
# Loads .env if present. Uses local k6, or falls back to the grafana/k6 Docker image.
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

if command -v k6 >/dev/null 2>&1; then
  exec k6 run "$SCRIPT" "$@"
elif command -v docker >/dev/null 2>&1; then
  ENV_ARGS=()
  [[ -f .env ]] && ENV_ARGS=(--env-file .env)
  exec docker run --rm -i \
    --user "$(id -u):$(id -g)" \
    "${ENV_ARGS[@]}" \
    -v "$PWD:/scripts" -w /scripts \
    grafana/k6:latest run "$SCRIPT" "$@"
else
  echo "Neither k6 nor docker found. Install k6: https://grafana.com/docs/k6/latest/set-up/install-k6/" >&2
  exit 1
fi
