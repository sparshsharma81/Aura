# Performance & hardening metrics

Every number in this file comes from a benchmark run on the machine below. Raw results (every run,
every status code) are committed under [`bench/results/`](bench/results/); the tables are generated
from those files with `node scripts/metrics-table.js <files...>`, not copied by hand.

## Test machine and configuration

|                |                                                                                 |
| -------------- | ------------------------------------------------------------------------------- |
| CPU            | Intel Core i5-13500H (12 cores / 16 threads), laptop                            |
| RAM            | 15.8 GB                                                                         |
| OS             | Windows 11 Home                                                                 |
| Node.js        | v22.20.0 (single process, no cluster)                                           |
| MongoDB        | 7.0.30, single-node replica set in Docker Desktop 29.0.1 (WSL2 backend)         |
| Redis          | 7.4.12 in Docker (persistence off)                                              |
| Load generator | autocannon 8 on the same machine (Steps 0–2); k6 in Docker (Step 4)             |
| Backend env    | `NODE_ENV=development`, `RATE_LIMIT_DISABLED=true` (see `scripts/bench-env.sh`) |

**Caveats.** Client, server and databases share one laptop, so absolute numbers are lower than a
dedicated server would give, and runs vary by a few percent. Other unrelated Docker containers were
running (idle) during the tests. Each figure is the median of 3 runs of 15 s with 10 concurrent
connections after a 3 s warm-up. Gzip sizes are flattering because the seeded text is repetitive;
compare raw sizes for the real reduction.

### Data set (`scripts/seed.js`, deterministic, seed 42)

50 users (5 private), 993 follow edges, 5,000 posts (skewed: a few prolific authors), 55,950 likes,
114,385 comments (log-uniform, 0–119 per post).

### Benchmark targets (`scripts/bench.js`)

Viewer: `user01`. Endpoints, chosen deterministically from the data:

- **feed**: `GET /api/v1/post/all` (first page)
- **profile**: `GET /api/v1/user/:id/profile` for the public user with the median post count (64 posts)
- **post**: `GET /api/v1/post/:id` for the post at the 90th percentile of comment count (74 comments)
- **comments**: `GET /api/v1/post/:id/comment/all` for the same post

### Reproduce

```bash
docker compose up -d                      # Mongo on :27018, Redis on :6379
source scripts/bench-env.sh               # points the backend at the LOCAL services only
node scripts/seed.js                      # drops and re-seeds aura_bench (refuses non-localhost URLs)
node backend/index.js > bench/server.log 2>&1 &
node scripts/bench.js --label 0-baseline  # writes bench/results/0-baseline.json
node scripts/metrics-table.js bench/results/0-baseline.json
```

## Baseline

Code as of commit `1adbc3c` (plus only the benchmark-only rate-limit switch).

| Run        | Endpoint | Avg latency | p95 latency | Req/s | Payload (raw) | Payload (gzip) | Non-2xx |
| ---------- | -------- | ----------: | ----------: | ----: | ------------: | -------------: | ------: |
| 0-baseline | feed     |    334.4 ms |    562.7 ms |  29.9 |      121.1 KB |         9.0 KB |       0 |
| 0-baseline | profile  |    658.0 ms |    819.3 ms |  14.7 |      510.8 KB |        40.1 KB |       0 |
| 0-baseline | post     |     78.5 ms |    123.5 ms | 127.8 |       24.4 KB |         2.4 KB |       0 |
| 0-baseline | comments |     53.5 ms |     86.2 ms | 188.0 |       23.1 KB |         2.1 KB |       0 |

Observations from reading the code:

- The feed was already cursor-paginated (10 posts per page, `?before=<postId>`), but every post
  populated **all** of its comments and their authors, so a 10-post page was 121 KB.
- The profile endpoint populated every post of the user **and** every comment of every post
  (plus the same for the viewer's own bookmarks): 511 KB for a 64-post profile.
- `GET /post/:id/comment/all` returned every comment with no limit.
- The feed recomputed the set of visible authors (a scan of all public users) on every request.
