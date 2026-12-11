#!/usr/bin/env bash
# Starts two backend instances (:5056, :5057) WITH rate limits, sharing the local Mongo + Redis.
cd "$(dirname "$0")/.." || exit 1
source scripts/bench-env.sh
unset RATE_LIMIT_DISABLED
for port in 5056 5057; do
  pid=$(netstat -ano | awk -v p=":$port " '$0 ~ p && /LISTENING/ {print $5; exit}')
  [ -n "$pid" ] && taskkill //PID "$pid" //F > /dev/null 2>&1
  PORT=$port node backend/index.js > "${BENCH_LOG_DIR:-/tmp}/aura-server-$port.log" 2>&1 &
done
for port in 5056 5057; do
  for _ in $(seq 1 30); do curl -sf "localhost:$port/api/health" > /dev/null && break; sleep 1; done
done
echo "limited servers up"
