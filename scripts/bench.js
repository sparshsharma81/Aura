/**
 * HTTP benchmark for the hot read endpoints (feed, profile, post detail, comments).
 *
 *   MONGO_URL=... node scripts/bench.js --label baseline [--base http://localhost:5055]
 *       [--duration 15] [--connections 10] [--runs 3] [--warmup 3]
 *
 * - Logs in as user01 (seeded by scripts/seed.js) and reuses the session cookie.
 * - Picks targets deterministically from the database: the public user with the median
 *   post count (profile) and the post at the 90th percentile of comment count (post detail).
 * - For each endpoint: measures the response body size once (raw and gzip), then runs
 *   autocannon `runs` times after a warm-up and reports the MEDIAN run. Latencies are
 *   recorded per response so avg/p50/p95/p99 are exact, not interpolated.
 * - Sends `Accept-Encoding: gzip` like a browser does.
 * Results are written to bench/results/<label>.json.
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

import autocannon from 'autocannon';
import mongoose from 'mongoose';

const args = Object.fromEntries(
  process.argv
    .slice(2)
    .map((arg, i, all) => (arg.startsWith('--') ? [arg.slice(2), all[i + 1]] : null))
    .filter(Boolean),
);
const label = args.label || 'run';
const base = args.base || 'http://localhost:5055';
const duration = Number(args.duration) || 15;
const connections = Number(args.connections) || 10;
const runs = Number(args.runs) || 3;
const warmup = Number(args.warmup ?? 3);
const only = args.only ? args.only.split(',') : null;

const login = async () => {
  const res = await fetch(`${base}/api/v1/user/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'user01@example.test', password: 'Password123!' }),
  });
  if (!res.ok) throw new Error(`login failed: ${res.status} ${await res.text()}`);
  const cookie = res.headers.getSetCookie().find((c) => c.startsWith('token='));
  return { cookie: cookie.split(';')[0], userId: (await res.json()).user._id };
};

const pickTargets = async (viewerId) => {
  await mongoose.connect(process.env.MONGO_URL);
  const db = mongoose.connection.db;
  const users = await db
    .collection('users')
    .aggregate([
      { $match: { isPrivate: false, _id: { $ne: new mongoose.Types.ObjectId(viewerId) } } },
      { $project: { n: { $size: '$posts' } } },
      { $sort: { n: 1, _id: 1 } },
    ])
    .toArray();
  const profile = users[Math.floor(users.length / 2)];
  const publicIds = (
    await db.collection('users').find({ isPrivate: false }).project({ _id: 1 }).toArray()
  ).map((u) => u._id);
  const posts = await db
    .collection('posts')
    .aggregate([
      { $match: { author: { $in: publicIds } } },
      { $project: { n: { $size: '$comments' } } },
      { $sort: { n: 1, _id: 1 } },
    ])
    .toArray();
  const post = posts[Math.floor(posts.length * 0.9)];
  await mongoose.disconnect();
  return {
    profileId: String(profile._id),
    profilePosts: profile.n,
    postId: String(post._id),
    postComments: post.n,
  };
};

const percentile = (sorted, p) =>
  sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];

const measureSize = async (url, cookie) => {
  const res = await fetch(url, { headers: { cookie, 'accept-encoding': 'identity' } });
  const body = Buffer.from(await res.arrayBuffer());
  if (!res.ok) throw new Error(`${url} -> ${res.status} ${body.toString().slice(0, 200)}`);
  return { status: res.status, rawBytes: body.length, gzipBytes: zlib.gzipSync(body).length };
};

const load = (url, cookie, seconds) =>
  new Promise((resolve, reject) => {
    const latencies = [];
    const statuses = {};
    const instance = autocannon(
      { url, connections, duration: seconds, headers: { cookie, 'accept-encoding': 'gzip' } },
      (error, result) => {
        if (error) return reject(error);
        latencies.sort((a, b) => a - b);
        const avg = latencies.reduce((a, b) => a + b, 0) / latencies.length;
        return resolve({
          requests: latencies.length,
          rps: result.requests.average,
          avgMs: avg,
          p50Ms: percentile(latencies, 50),
          p95Ms: percentile(latencies, 95),
          p99Ms: percentile(latencies, 99),
          non2xx: result.non2xx,
          errors: result.errors,
          timeouts: result.timeouts,
          statuses,
        });
      },
    );
    instance.on('response', (client, statusCode, resBytes, responseTime) => {
      latencies.push(responseTime);
      statuses[statusCode] = (statuses[statusCode] || 0) + 1;
    });
  });

const median = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];

const main = async () => {
  const { cookie, userId } = await login();
  const targets = await pickTargets(userId);
  const endpoints = {
    feed: '/api/v1/post/all',
    profile: `/api/v1/user/${targets.profileId}/profile`,
    post: `/api/v1/post/${targets.postId}`,
    comments: `/api/v1/post/${targets.postId}/comment/all`,
  };
  console.info(`[bench] ${label}: targets`, targets);

  const results = {};
  for (const [name, route] of Object.entries(endpoints)) {
    if (only && !only.includes(name)) continue;
    const url = `${base}${route}`;
    const size = await measureSize(url, cookie);
    if (warmup) await load(url, cookie, warmup);
    const all = [];
    for (let i = 0; i < runs; i += 1) all.push(await load(url, cookie, duration));
    const byRps = [...all].sort((a, b) => a.rps - b.rps);
    const pick = byRps[Math.floor(byRps.length / 2)];
    results[name] = {
      route,
      ...size,
      median: {
        rps: median(all.map((r) => r.rps)),
        avgMs: median(all.map((r) => r.avgMs)),
        p95Ms: median(all.map((r) => r.p95Ms)),
        p99Ms: median(all.map((r) => r.p99Ms)),
      },
      runs: all,
      medianRunStatuses: pick.statuses,
    };
    const m = results[name].median;
    console.info(
      `[bench] ${name.padEnd(8)} rps=${m.rps.toFixed(1)} avg=${m.avgMs.toFixed(1)}ms p95=${m.p95Ms.toFixed(1)}ms raw=${size.rawBytes}B gzip=${size.gzipBytes}B non2xx=${all.map((r) => r.non2xx).join('/')}`,
    );
  }

  const out = path.resolve('bench/results', `${label}.json`);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(
    out,
    JSON.stringify(
      { label, at: new Date().toISOString(), base, duration, connections, runs, warmup, targets, results },
      null,
      2,
    ),
  );
  console.info(`[bench] wrote ${out}`);
};

main().catch((error) => {
  console.error('[bench] failed:', error);
  process.exit(1);
});
