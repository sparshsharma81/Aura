/**
 * Breaks the local Redis container in three ways while the app is running, and checks that
 * requests keep succeeding (fallbacks), /health reports "reconnecting", and the client recovers.
 *
 *   REDIS_HEARTBEAT_MS=2000 bash scripts/restart-bench-server.sh   # server on :5055
 *   node scripts/verify-redis-resilience.js [--base http://localhost:5055] [--container aura-redis-1]
 *
 * Results are written to bench/results/redis-resilience.json.
 */
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : fallback;
};
const BASE = arg('base', 'http://localhost:5055');
const CONTAINER = arg('container', 'aura-redis-1');
const OUTAGE_MS = Number(arg('outage-ms', 30_000));

const docker = (cmd) => execSync(`docker ${cmd} ${CONTAINER}`, { stdio: 'pipe' }).toString().trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const health = async () => (await (await fetch(`${BASE}/health`)).json()).checks.redis;

/** Polls /health until predicate(redis) is true; returns { ms, redis }. */
const waitFor = async (label, predicate, timeoutMs) => {
  const started = Date.now();
  let last;
  while (Date.now() - started < timeoutMs) {
    last = await health().catch((e) => ({ status: `health failed: ${e.message}` }));
    if (predicate(last)) return { ms: Date.now() - started, redis: last };
    await sleep(250);
  }
  throw new Error(`${label}: not reached in ${timeoutMs} ms (last: ${JSON.stringify(last)})`);
};

const login = async () => {
  const res = await fetch(`${BASE}/api/v1/user/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'user01@example.test', password: 'Password123!' }),
  });
  assert.equal(res.status, 200, 'login');
  return res.headers
    .getSetCookie()
    .find((c) => c.startsWith('token='))
    .split(';')[0];
};

/** n feed requests: statuses, X-Cache values and max latency. */
const burst = async (cookie, n = 10) => {
  const out = { statuses: {}, cache: {}, maxMs: 0 };
  for (let i = 0; i < n; i += 1) {
    const t = Date.now();
    const res = await fetch(`${BASE}/api/v1/post/all`, { headers: { cookie } });
    await res.arrayBuffer();
    out.maxMs = Math.max(out.maxMs, Date.now() - t);
    out.statuses[res.status] = (out.statuses[res.status] || 0) + 1;
    const c = res.headers.get('x-cache') || 'none';
    out.cache[c] = (out.cache[c] || 0) + 1;
  }
  return out;
};

const isUp = (r) => r.status === 'up';
const results = {};

await waitFor('initially up', isUp, 15_000);
const cookie = await login();

// A. Container stopped for OUTAGE_MS, then started.
{
  docker('stop');
  const detected = await waitFor('A: reconnecting', (r) => r.status === 'reconnecting', 15_000);
  const during = await burst(cookie);
  const loginDuring = await login().then(() => 'ok');
  await sleep(OUTAGE_MS);
  const late = await health();
  docker('start');
  const recovered = await waitFor('A: recovered', isUp, 30_000);
  await burst(cookie, 1);
  const after = await burst(cookie, 3);
  results.containerStopped = {
    detectedMs: detected.ms,
    healthDuring: detected.redis,
    healthAfterOutage: late,
    requestsDuringOutage: during,
    loginDuringOutage: loginDuring,
    recoveredMsAfterStart: recovered.ms,
    requestsAfterRecovery: after,
  };
  assert.deepEqual(Object.keys(during.statuses), ['200'], 'all requests succeed during the outage');
  assert.equal(late.status, 'reconnecting', '/health still says reconnecting after a long outage');
  assert.ok(after.cache.HIT >= 1, 'cache is used again after recovery');
}

// B. The server closes the client connection.
{
  execSync(`docker exec ${CONTAINER} redis-cli CLIENT KILL TYPE normal`, { stdio: 'pipe' });
  await sleep(100);
  const recovered = await waitFor('B: recovered', isUp, 15_000);
  results.connectionKilled = { recoveredMs: recovered.ms, requests: await burst(cookie, 5) };
  assert.deepEqual(Object.keys(results.connectionKilled.requests.statuses), ['200']);
}

// C. Frozen server: the socket stays open but nothing answers (half-open connection).
{
  docker('pause');
  const detected = await waitFor('C: detected', (r) => r.status !== 'up', 30_000);
  const during = await burst(cookie, 5);
  const reconnecting = await waitFor('C: reconnecting', (r) => r.status === 'reconnecting', 30_000);
  docker('unpause');
  const recovered = await waitFor('C: recovered', isUp, 40_000);
  results.serverFrozen = {
    detectedMs: detected.ms,
    firstHealth: detected.redis,
    reconnectingAfterMs: detected.ms + reconnecting.ms,
    requestsWhileFrozen: during,
    recoveredMsAfterUnpause: recovered.ms,
  };
  assert.deepEqual(Object.keys(during.statuses), ['200'], 'requests succeed while Redis is frozen');
}

console.info(JSON.stringify(results, null, 2));
const out = path.resolve('bench/results/redis-resilience.json');
fs.writeFileSync(
  out,
  JSON.stringify({ at: new Date().toISOString(), base: BASE, outageMs: OUTAGE_MS, results }, null, 2),
);
console.info(`all scenarios passed; wrote ${out}`);
