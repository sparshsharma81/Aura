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

## Step 1: Cursor pagination and slim post payloads

What changed:

- Opaque keyset cursor (`createdAt` + `_id`, base64url) on the feed, hashtag pages, own posts,
  profile grids and comments. The legacy `?before=<postId>` parameter is still accepted.
- Posts in lists and on the detail endpoint carry `commentCount` instead of every comment with its
  author; comments load from `GET /post/:id/comment/all?cursor=` (20 per page, max 50).
- Profile returns the first 24 posts plus `postsHasMore`/`postsCursor`; the rest comes from the new
  `GET /user/:id/posts?cursor=`. The React profile grid and comment dialog infinite-scroll.
- Indexes: `{author, createdAt, _id}`, `{hashtags, createdAt, _id}`, `{post, createdAt, _id}`
  (comments). `explain()` on the local data set shows every paginated query as `IXSCAN` with no
  in-memory `SORT` stage, examining only the documents it returns (feed: 11 docs, comments: 9,
  profile page: 25, hashtag page: 11).

**Not like-for-like:** profile and comments now return a first page (24 posts / 20 comments)
instead of everything (64 posts / 74 comments), which is the point of the change. Feed and post
detail return the same posts as before, minus the embedded comment arrays.

| Run          | Endpoint | Avg latency | p95 latency | Req/s | Payload (raw) | Payload (gzip) | Non-2xx |
| ------------ | -------- | ----------: | ----------: | ----: | ------------: | -------------: | ------: |
| 0-baseline   | feed     |    334.4 ms |    562.7 ms |  29.9 |      121.1 KB |         9.0 KB |       0 |
| 1-pagination | feed     |     59.1 ms |    110.5 ms | 168.9 |        9.4 KB |         1.5 KB |       0 |
| 0-baseline   | profile  |    658.0 ms |    819.3 ms |  14.7 |      510.8 KB |        40.1 KB |       0 |
| 1-pagination | profile  |     49.1 ms |     84.1 ms | 204.4 |       23.4 KB |         2.9 KB |       0 |
| 0-baseline   | post     |     78.5 ms |    123.5 ms | 127.8 |       24.4 KB |         2.4 KB |       0 |
| 1-pagination | post     |     37.8 ms |     65.9 ms | 264.9 |        1.3 KB |         0.4 KB |       0 |
| 0-baseline   | comments |     53.5 ms |     86.2 ms | 188.0 |       23.1 KB |         2.1 KB |       0 |
| 1-pagination | comments |     31.8 ms |     62.2 ms | 315.3 |        6.4 KB |         1.0 KB |       0 |

Relative change vs. baseline:

| Endpoint | Raw payload | Avg latency | p95 latency | Throughput |
| -------- | ----------: | ----------: | ----------: | ---------: |
| feed     |      −92.2% |      −82.3% |      −80.4% |      5.64× |
| profile  |      −95.4% |      −92.5% |      −89.7% |     13.93× |
| post     |      −94.7% |      −51.9% |      −46.6% |      2.07× |
| comments |      −72.5% |      −40.5% |      −27.8% |      1.68× |

Reproduce: `bash scripts/restart-bench-server.sh && node scripts/bench.js --label 1-pagination`
(with `scripts/bench-env.sh` sourced).
