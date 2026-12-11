#!/usr/bin/env bash
# Runs the k6 mixed workload at several concurrency levels against one backend build.
#   bash scripts/run-k6.sh <label-prefix> <backend-entry> [port] [levels...]
#   bash scripts/run-k6.sh 4-k6 backend/index.js 5055 50 100 200
#   bash scripts/run-k6.sh 4-k6-baseline bench/baseline-src/backend/index.js 5060 50 100 200
# Before each level: re-seed the local DB, flush Redis, restart the server (identical start state).
set -e
cd "$(dirname "$0")/.."
prefix=$1; entry=$2; port=${3:-5055}; shift 3 || true
levels=${*:-50 100 200}
source scripts/bench-env.sh
export PORT=$port
repo=$(pwd -W 2>/dev/null || pwd)
for vus in $levels; do
  node scripts/seed.js > /dev/null
  docker exec aura-redis-1 redis-cli FLUSHALL > /dev/null
  pid=$(netstat -ano | awk -v p=":$port " '$0 ~ p && /LISTENING/ {print $5; exit}')
  [ -n "$pid" ] && taskkill //PID "$pid" //F > /dev/null 2>&1 && sleep 1
  node "$entry" > "${BENCH_LOG_DIR:-/tmp}/aura-server-$port.log" 2>&1 &
  for _ in $(seq 1 30); do curl -sf "localhost:$port/api/health" > /dev/null && break; sleep 1; done
  MSYS_NO_PATHCONV=1 docker run --rm \
    -v "$repo/load:/scripts" -v "$repo/bench/results:/results" \
    -e BASE="http://host.docker.internal:$port" -e VUS="$vus" -e LABEL="$prefix-$vus" \
    -e DURATION="${DURATION:-60s}" grafana/k6:0.57.0 run --quiet /scripts/k6-social.js
done
