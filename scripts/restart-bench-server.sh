#!/usr/bin/env bash
# Restarts the benchmark backend on :5055 (only the process listening on that port).
cd "$(dirname "$0")/.." || exit 1
source scripts/bench-env.sh
pid=$(netstat -ano | awk '/:5055 .*LISTENING/ {print $5; exit}')
[ -n "$pid" ] && taskkill //PID "$pid" //F > /dev/null 2>&1
sleep 1
node backend/index.js > "${BENCH_LOG_DIR:-/tmp}/aura-server.log" 2>&1 &
for _ in $(seq 1 30); do curl -sf "localhost:$PORT/api/health" > /dev/null && { echo "server up"; exit 0; }; sleep 1; done
echo "server failed to start"; tail -20 "${BENCH_LOG_DIR:-/tmp}/aura-server.log"; exit 1
