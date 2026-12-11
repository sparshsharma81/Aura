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

## Step 2: Redis caching

What changed (`backend/utils/redis.js`, `backend/utils/cache.js`):

- ioredis client, optional (`REDIS_URL`). Read-through JSON cache for post detail, the
  viewer-independent part of profiles (+ first grid page), block/mute lists, follower/privacy
  data and feed pages.
- Feed pages cache only post **ids** under a generation counter (`feed:gen`, bumped on new/deleted
  posts, follows, blocks, mutes, privacy changes); posts are hydrated from per-post keys, so a
  like or comment invalidates one key instead of every feed.
- Invalidation after every write that affects cached data: like/unlike, comment, edit, delete
  (incl. moderator removal), follow/unfollow, follow request/approve/decline, block/mute, profile
  edit (privacy, avatar), admin user removal (full purge).
- TTLs: post 120 s, profile 120 s, feed page 60 s, relationships 120 s, follower/privacy 300 s.
- Graceful degradation: no offline queue, 250 ms command timeout, every cache call falls back to
  MongoDB; on reconnect the cache namespace is purged so invalidations missed during the outage
  cannot serve stale data.
- `X-Cache: HIT|MISS` response header on cached endpoints.
- Correctness check `node scripts/verify-cache.js` (5 scenarios: like, comment, delete, private
  follow request/approve, block/unblock): all passed.

Method: re-seeded the database, flushed Redis, restarted the server, then ran the same benchmark.
The 3 s warm-up fills the cache, so the measured runs are **cache hits** (read-only workload).
`2-redis-down` was run with the Redis container stopped (`docker stop aura-redis-1`) while the
server kept running.

| Run           | Endpoint | Avg latency | p95 latency |  Req/s | Payload (raw) | Payload (gzip) | Non-2xx |
| ------------- | -------- | ----------: | ----------: | -----: | ------------: | -------------: | ------: |
| 0-baseline    | feed     |    334.4 ms |    562.7 ms |   29.9 |      121.1 KB |         9.0 KB |       0 |
| 1-pagination  | feed     |     59.1 ms |    110.5 ms |  168.9 |        9.4 KB |         1.5 KB |       0 |
| 2-redis-cache | feed     |      8.9 ms |     15.7 ms | 1122.1 |        9.4 KB |         1.5 KB |       0 |
| 2-redis-down  | feed     |     45.0 ms |     79.2 ms |  222.5 |        9.4 KB |         1.5 KB |       0 |
| 0-baseline    | profile  |    658.0 ms |    819.3 ms |   14.7 |      510.8 KB |        40.1 KB |       0 |
| 1-pagination  | profile  |     49.1 ms |     84.1 ms |  204.4 |       23.4 KB |         2.9 KB |       0 |
| 2-redis-cache | profile  |      8.8 ms |     15.5 ms | 1142.2 |       23.4 KB |         2.9 KB |       0 |
| 2-redis-down  | profile  |     48.6 ms |     91.6 ms |  206.3 |       23.4 KB |         2.9 KB |       0 |
| 0-baseline    | post     |     78.5 ms |    123.5 ms |  127.8 |       24.4 KB |         2.4 KB |       0 |
| 1-pagination  | post     |     37.8 ms |     65.9 ms |  264.9 |        1.3 KB |         0.4 KB |       0 |
| 2-redis-cache | post     |     10.8 ms |     23.6 ms |  923.1 |        1.3 KB |         0.4 KB |       0 |
| 2-redis-down  | post     |     33.6 ms |     63.2 ms |  297.8 |        1.3 KB |         0.4 KB |       0 |
| 0-baseline    | comments |     53.5 ms |     86.2 ms |  188.0 |       23.1 KB |         2.1 KB |       0 |
| 1-pagination  | comments |     31.8 ms |     62.2 ms |  315.3 |        6.4 KB |         1.0 KB |       0 |
| 2-redis-cache | comments |     26.4 ms |     48.0 ms |  379.0 |        6.4 KB |         1.0 KB |       0 |
| 2-redis-down  | comments |     25.5 ms |     49.2 ms |  392.9 |        6.4 KB |         1.0 KB |       0 |

Cache-hit change:

| Endpoint | vs. baseline: avg / p95 / throughput | vs. Step 1: avg / p95 / throughput |
| -------- | ------------------------------------ | ---------------------------------- |
| feed     | −97.3% / −97.2% / 37.5×              | −84.9% / −85.8% / 6.64×            |
| profile  | −98.7% / −98.1% / 77.9×              | −82.2% / −81.5% / 5.59×            |
| post     | −86.2% / −80.9% / 7.2×               | −71.3% / −64.3% / 3.48×            |

Notes:

- **Noise floor.** The comments endpoint is _not_ cached and its code did not change after Step 1,
  yet it measured 315 → 379 req/s across sessions. Treat differences of ~20% between sessions as
  noise; the cache-hit gains above are far outside that range.
- **Redis down:** 0 errors and 0 non-2xx responses across all runs; throughput returns to the
  Step 1 level (within the noise floor), confirming the fallback path. After `docker start`, the
  server logged `[redis] Reconnected` and the next requests were `MISS` then `HIT`.
- Cache-**miss** latency was not benchmarked separately; a miss runs the Step 1 code path plus
  one or two Redis round trips.
- Hit-path numbers represent a read-heavy steady state; Step 4 measures a mixed read/write load.

Reproduce:

```bash
node scripts/seed.js && docker exec aura-redis-1 redis-cli FLUSHALL
bash scripts/restart-bench-server.sh
node scripts/bench.js --label 2-redis-cache
docker stop aura-redis-1 && node scripts/bench.js --label 2-redis-down; docker start aura-redis-1
```

## Step 3: Security hardening

Results from `scripts/security-check.js` (raw: `bench/results/3-security*.json`), run against
**two** backend instances (`:5056`, `:5057`) with rate limits enabled, sharing one Redis.
Requests alternate between the instances.

| Check                                                | Before (baseline code)                                   | After, Redis up       | After, Redis down                   |
| ---------------------------------------------------- | -------------------------------------------------------- | --------------------- | ----------------------------------- |
| Login with `{"email":{"$gt":""}}` + a valid password | **200, logged in as `user01`**                           | 400                   | 400                                 |
| Failed logins on one account before 429              | 20/IP limit only, per instance (from code, not measured) | 429 on attempt **11** | 429 on attempt 21 (10 per instance) |
| Messages per user per minute before 429              | no limit (from code, not measured)                       | 429 on message **31** | 429 on message 61 (30 per instance) |
| Malformed write payloads (9 cases)                   | not measured                                             | all 400               | all 400                             |
| Password hash format (new signup)                    | `$2b$10$` (bcrypt; from code)                            | `$2b$10$`             | `$2b$10$`                           |

What changed:

- **Validation (zod)** on register, login, new post, edit post, comment, send message, message
  reaction, profile edit, follow, follow code and report creation
  (`backend/validation/schemas.js`). Parsed values replace `req.body`, so query operators can no
  longer reach MongoDB. Error messages match the ones the UI already showed.
  - Found while testing: the login endpoint accepted `{"email": {"$gt": ""}}` and logged in as the
    first account whose password matched (verified on the seeded data before the fix: HTTP 200 as
    `user01`). Fixed by the login schema.
  - Behaviour changes: new usernames must match `[a-zA-Z0-9._]{1,30}` (the same pattern used
    for @mentions); passwords are capped at 72 characters (bcrypt ignores bytes after 72).
- **Rate limiting on Redis** (`rate-limit-redis`), shared by all instances: global API limit
  (1000/15 min/IP), auth (20/15 min/IP), failed logins per account (10/15 min, any IP; new),
  messages (30/min/user; new). If Redis is unavailable each instance counts in memory, so limits
  stay on (the Redis-down column above).
- **Passwords:** already hashed with bcrypt (`bcryptjs`, cost 10) at signup; follow codes too.
- **Secrets:** no hardcoded secrets in the working tree. Git history scanned for credential
  patterns: the only matches were placeholders in an old README (`your_jwt_secret_key`, etc.).
  `.env.example` documents every variable, including the new `REDIS_URL`. The server now warns at
  startup if `JWT_SECRET` is shorter than 32 characters.

Reproduce:

```bash
bash scripts/start-limited-servers.sh       # :5056 and :5057, rate limits ON
node scripts/security-check.js              # Redis up
docker stop aura-redis-1 && bash scripts/start-limited-servers.sh \
  && node scripts/security-check.js --label 3-security-redis-down; docker start aura-redis-1
```

## Step 4: Load test (k6, mixed workload with Socket.IO)

Script: [`load/k6-social.js`](load/k6-social.js), runner: `scripts/run-k6.sh`. k6 0.57.0 runs in
Docker and reaches the backend through `host.docker.internal` (Docker Desktop NAT), on the same
laptop as the server and databases.

Workload per virtual user (VU), with 0.5–1.5 s think time between actions:
feed → next feed page → open 2 random posts (detail + comments) → 30% like/unlike, 10% comment →
open an author's profile → 20% send a direct message. Alongside, 20% as many socket VUs hold real
Socket.IO connections (Engine.IO v4 handshake, ping/pong, reconnect every 20 s) and count the
`newMessage` events pushed to them. Each level runs 60 s; before each level the database is
re-seeded, Redis flushed and the server restarted. Error rate = failed HTTP requests (non-2xx/3xx
or network errors) of the browsing VUs; the 50 logins in `setup()` are excluded.

**Before** = baseline code (commit `25e7f06`: original app + the benchmark-only rate-limit switch).
**After** = this branch after Step 3 (pagination + Redis cache + validation/rate limiting, with
`RATE_LIMIT_DISABLED=true` so the test measures capacity, not 429s).

| Run               | VUs (+ socket VUs) | HTTP requests | Req/s | Avg latency | p95 latency | p99 latency | Error rate | Socket sessions | `newMessage` events |
| ----------------- | -----------------: | ------------: | ----: | ----------: | ----------: | ----------: | ---------: | --------------: | ------------------: |
| 4-k6-baseline-50  |           50 (+10) |          1739 |  21.2 |      1.24 s |      3.64 s |      8.34 s |      0.00% |              30 |                  12 |
| 4-k6-baseline-100 |          100 (+20) |          2030 |  22.5 |      2.87 s |      8.65 s |     21.30 s |      0.00% |              60 |                  19 |
| 4-k6-baseline-200 |          200 (+40) |          2287 |  23.9 |      6.15 s |     18.47 s |     52.42 s |      0.70% |             119 |                  19 |
| 4-k6-50           |           50 (+10) |          4014 |  55.7 |     32.8 ms |     88.1 ms |    530.5 ms |      0.00% |              30 |                  23 |
| 4-k6-100          |          100 (+20) |          7838 | 107.5 |     53.0 ms |    134.4 ms |    739.8 ms |      0.00% |              60 |                 132 |
| 4-k6-200          |          200 (+40) |         14265 | 195.8 |    133.8 ms |    390.1 ms |      1.38 s |      0.00% |             120 |                 458 |

| VUs | Throughput (after ÷ before) | p95 latency change | Feed p95 (before → after) | Profile p95 (before → after) |
| --: | --------------------------: | -----------------: | ------------------------: | ---------------------------: |
|  50 |                        2.6× |             −97.6% |           2.71 s → 563 ms |              8.91 s → 110 ms |
| 100 |                        4.8× |             −98.4% |           6.80 s → 769 ms |             24.32 s → 146 ms |
| 200 |                        8.2× |             −97.9% |          15.11 s → 1.42 s |             57.51 s → 439 ms |

Reading the results:

- The baseline is saturated already at 50 VUs: throughput stays at ~21–24 req/s however many users
  are added, so latency grows with the queue (p95 18.5 s at 200 VUs) and 0.70% of requests failed
  (connection timeouts) at 200 VUs.
- After the changes, throughput grows with the number of users (~1 req/s per VU, which is what the
  think time allows), with 0 failed requests at every level. Latency does rise at 200 VUs
  (p95 390 ms, p99 1.38 s), so this single Node process on this laptop is approaching its limit there.
- The feed has the highest p95 after the changes: every level starts from a cold cache with all
  VUs requesting their first feed page at once, and per-viewer feed pages are cache misses the
  first time.
- Realtime: every socket session connected (0 rejected) at every level; `newMessage` counts depend
  on how many messages happened to target a user with an open socket, so they are a delivery
  sanity check rather than a throughput metric. Socket.IO delivery latency was not measured.

Reproduce:

```bash
git archive 25e7f06 backend | tar -x -C bench/baseline-src   # baseline code (gitignored)
bash scripts/run-k6.sh 4-k6-baseline bench/baseline-src/backend/index.js 5060 50 100 200
bash scripts/run-k6.sh 4-k6 backend/index.js 5055 50 100 200
node scripts/k6-table.js bench/results/4-k6-*.json
```
