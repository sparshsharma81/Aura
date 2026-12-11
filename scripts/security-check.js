/**
 * Security checks against LOCAL servers started WITHOUT RATE_LIMIT_DISABLED (see METRICS.md):
 *   node scripts/security-check.js --a http://localhost:5056 --b http://localhost:5057 [--label 3-security]
 * Two instances share one Redis, so limits must hold across both. Writes bench/results/<label>.json.
 */
import fs from 'node:fs';
import path from 'node:path';

import Redis from 'ioredis';
import mongoose from 'mongoose';

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : fallback;
};
const A = `${arg('a', 'http://localhost:5056')}/api/v1`;
const B = `${arg('b', 'http://localhost:5057')}/api/v1`;
const label = arg('label', '3-security');
const results = {};

const post = (base, route, body, cookie) =>
  fetch(`${base}${route}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(cookie ? { cookie } : {}) },
    body: JSON.stringify(body),
  });

const resetLimits = async () => {
  if (!process.env.REDIS_URL) return;
  const redis = new Redis(process.env.REDIS_URL, {
    lazyConnect: true,
    maxRetriesPerRequest: 0,
    retryStrategy: () => null,
  });
  redis.on('error', () => {});
  try {
    await redis.connect();
    const keys = await redis.keys('rl:*');
    if (keys.length) await redis.del(...keys);
    await redis.quit();
  } catch {
    redis.disconnect(); // Redis is down: the servers count in memory
  }
};

/** Sends requests until the first 429 (or `max`); returns the 1-based index of that request. */
const firstLimited = async (send, max) => {
  for (let i = 1; i <= max; i += 1) {
    const res = await send(i);
    if (res.status === 429) return i;
  }
  return null;
};

await resetLimits();

// 1. NoSQL operator injection in login (was: logged in as the first matching account).
{
  const res = await post(A, '/user/login', { email: { $gt: '' }, password: 'Password123!' });
  results.loginOperatorInjection = { status: res.status, loggedIn: res.status === 200 };
}

// 2. Failed logins against one account, alternating between the two instances.
results.failedLoginsPerAccountUntil429 = await firstLimited(
  (i) => post(i % 2 ? A : B, '/user/login', { email: 'user02@example.test', password: `wrong-${i}` }),
  30,
);

// 3. Message sending burst (one account, alternating instances).
{
  const res = await post(A, '/user/login', { email: 'user03@example.test', password: 'Password123!' });
  const cookie = res.headers
    .getSetCookie()
    .find((c) => c.startsWith('token='))
    .split(';')[0];
  const { user } = await res.json();
  await mongoose.connect(process.env.MONGO_URL);
  const other = await mongoose.connection.db
    .collection('users')
    .findOne({ username: 'user04' }, { projection: { _id: 1 } });
  results.messagesPerMinuteUntil429 = await firstLimited(
    (i) => post(i % 2 ? A : B, `/message/send/${other._id}`, { textMessage: `burst ${i}` }, cookie),
    70,
  );
  results.messageSender = user.username;

  // 4. Password storage: hash format of a seeded account and of a freshly registered one.
  const suffix = Date.now().toString(36);
  await post(B, '/user/register', {
    username: `sec_${suffix}`,
    email: `sec_${suffix}@example.test`,
    password: 'Another-pass-1',
  });
  const users = mongoose.connection.db.collection('users');
  const fresh = await users.findOne({ username: `sec_${suffix}` }, { projection: { password: 1 } });
  results.passwordHashFormat = fresh?.password?.slice(0, 7); // "$2b$10$" = bcrypt, cost 10
  await users.deleteOne({ username: `sec_${suffix}` });
  await mongoose.disconnect();
}

// 5. Validation of malformed write requests (expect 400, never 500).
{
  const login = await post(A, '/user/login', { email: 'user05@example.test', password: 'Password123!' });
  const cookie = login.headers
    .getSetCookie()
    .find((c) => c.startsWith('token='))
    .split(';')[0];
  const someId = '0123456789abcdef01234567';
  const cases = {
    'register: object username': [
      '/user/register',
      { username: { $ne: 1 }, email: 'x@y.zz', password: 'abcdef' },
    ],
    'register: bad email': ['/user/register', { username: 'okname', email: 'nope', password: 'abcdef' }],
    'register: 100-char password': [
      '/user/register',
      { username: 'okname', email: 'ok@y.zz', password: 'a'.repeat(100) },
    ],
    'comment: empty': [`/post/${someId}/comment`, { text: '   ' }],
    'comment: object': [`/post/${someId}/comment`, { text: { $gt: '' } }],
    'comment: 501 chars': [`/post/${someId}/comment`, { text: 'a'.repeat(501) }],
    'message: bad replyToId': [`/message/send/${someId}`, { textMessage: 'hi', replyToId: 'x' }],
    'report: bad reason': ['/safety/reports', { targetType: 'post', targetId: someId, reason: 'nope' }],
    'follow: object code': [`/user/followorunfollow/${someId}`, { code: { $ne: null } }],
  };
  results.validation = {};
  for (const [name, [route, body]] of Object.entries(cases)) {
    const res = await post(A, route, body, cookie);
    results.validation[name] = res.status;
  }
}

// 6. Failed logins from one IP across different accounts (IP limit, counted after the steps above).
results.authRequestsPerIpUntil429AfterSteps1to5 = await firstLimited(
  (i) => post(i % 2 ? A : B, '/user/login', { email: `nobody${i}@example.test`, password: 'x' }),
  30,
);

console.info(JSON.stringify(results, null, 2));
const out = path.resolve('bench/results', `${label}.json`);
fs.writeFileSync(out, JSON.stringify({ label, at: new Date().toISOString(), A, B, results }, null, 2));
console.info(`wrote ${out}`);
