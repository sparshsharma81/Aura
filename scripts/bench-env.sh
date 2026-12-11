# Source this before starting the backend for benchmarks: it overrides .env with LOCAL services only.
#   source scripts/bench-env.sh && node backend/index.js
export MONGO_URL="mongodb://localhost:27018/aura_bench?replicaSet=rs0&directConnection=true"
export REDIS_URL="redis://localhost:6379"
export PORT=5055
export NODE_ENV=development
export RATE_LIMIT_DISABLED=true
