/**
 * End-to-end check that cached reads are invalidated by writes. Run against the seeded LOCAL
 * benchmark server (it likes, comments, follows, blocks and deletes a post):
 *   node scripts/verify-cache.js [--base http://localhost:5055]
 */
import assert from 'node:assert/strict';

const baseArg = process.argv.indexOf('--base');
const BASE = `${baseArg > -1 ? process.argv[baseArg + 1] : 'http://localhost:5055'}/api/v1`;

const login = async (n) => {
  const res = await fetch(`${BASE}/user/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: `user${n}@example.test`, password: 'Password123!' }),
  });
  assert.equal(res.status, 200, `login user${n}`);
  const cookie = res.headers
    .getSetCookie()
    .find((c) => c.startsWith('token='))
    .split(';')[0];
  const { user } = await res.json();
  const call = async (method, path, body) => {
    const r = await fetch(`${BASE}${path}`, {
      method,
      headers: { cookie, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: r.status, cache: r.headers.get('x-cache'), body: await r.json() };
  };
  return {
    id: user._id,
    get: (p) => call('GET', p),
    post: (p, b) => call('POST', p, b),
    del: (p) => call('DELETE', p),
  };
};

const check = (name, fn) =>
  fn().then(
    () => console.info(`  ok  ${name}`),
    (error) => {
      console.error(`  FAIL ${name}: ${error.message}`);
      process.exitCode = 1;
    },
  );

const a = await login('01');
const b = await login('02');
const priv = await login('50'); // seeded private account

await check('post detail: MISS then HIT, like invalidates', async () => {
  const feed = await a.get('/post/all');
  const post = feed.body.posts.find((p) => !p.likes.includes(a.id));
  const first = await a.get(`/post/${post._id}`);
  const second = await a.get(`/post/${post._id}`);
  assert.equal(second.cache, 'HIT');
  assert.deepEqual(second.body, first.body);
  await a.get(`/post/${post._id}/like`);
  const afterLike = await a.get(`/post/${post._id}`);
  assert.equal(afterLike.cache, 'MISS');
  assert.ok(afterLike.body.post.likes.includes(a.id), 'like visible after invalidation');
  await a.get(`/post/${post._id}/dislike`);
  assert.ok(!(await a.get(`/post/${post._id}`)).body.post.likes.includes(a.id), 'unlike visible');
});

await check('feed: cached page reflects new likes and comments', async () => {
  await a.get('/post/all');
  const cachedFeed = await a.get('/post/all');
  assert.equal(cachedFeed.cache, 'HIT');
  const post = cachedFeed.body.posts[0];
  const { status } = await b.post(`/post/${post._id}/comment`, { text: 'cache check comment' });
  assert.equal(status, 201);
  const after = await a.get('/post/all');
  assert.equal(after.cache, 'HIT', 'page ids still cached');
  assert.equal(after.body.posts[0].commentCount, post.commentCount + 1, 'post hydrated fresh');
});

await check('feed: deleting a post removes it from cached feeds', async () => {
  const own = await a.get('/post/userpost/all');
  const victim = own.body.posts[0];
  await b.get('/post/all');
  const before = await b.get('/post/all');
  assert.equal(before.cache, 'HIT');
  assert.equal((await a.del(`/post/delete/${victim._id}`)).status, 200);
  const after = await b.get('/post/all');
  assert.ok(!after.body.posts.some((p) => p._id === victim._id), 'deleted post gone');
  assert.equal((await b.get(`/post/${victim._id}`)).status, 404);
});

await check('profile: follow request flag and private lock are fresh', async () => {
  const before = await a.get(`/user/${priv.id}/profile`);
  await a.get(`/user/${priv.id}/profile`);
  const cachedProfile = await a.get(`/user/${priv.id}/profile`);
  assert.equal(cachedProfile.cache, 'HIT');
  const following = before.body.user.followers.includes(a.id);
  if (following) await a.post(`/user/followorunfollow/${priv.id}`, {}); // start from "not following"
  const locked = await a.get(`/user/${priv.id}/profile`);
  assert.equal(locked.body.user.isLocked, true);
  assert.equal(locked.body.user.posts.length, 0, 'no posts leak from the cached snapshot');
  const req = await a.post(`/user/followorunfollow/${priv.id}`, {});
  assert.equal(req.body.type, 'requested');
  assert.equal((await a.get(`/user/${priv.id}/profile`)).body.user.requested, true);
  assert.equal((await priv.post(`/user/follow-requests/${a.id}/approve`)).status, 200);
  const unlocked = await a.get(`/user/${priv.id}/profile`);
  assert.equal(unlocked.body.user.isLocked, false);
  assert.ok(unlocked.body.user.posts.length > 0, 'posts visible after approval');
  if (!following) await a.post(`/user/followorunfollow/${priv.id}`, {}); // restore
});

await check('block: profile and post become unavailable immediately', async () => {
  await b.get(`/user/${a.id}/profile`);
  assert.equal((await b.get(`/user/${a.id}/profile`)).cache, 'HIT');
  const { body } = await a.get('/post/userpost/all');
  const post = body.posts[0];
  await b.get(`/post/${post._id}`);
  assert.equal((await a.post(`/safety/block/${b.id}`)).body.blocked, true);
  assert.equal((await b.get(`/user/${a.id}/profile`)).status, 404, 'blocked viewer sees 404');
  assert.equal((await b.get(`/post/${post._id}`)).status, 403, 'blocked viewer cannot open post');
  const feed = await b.get('/post/all');
  assert.ok(!feed.body.posts.some((p) => p.author._id === a.id), 'blocker posts gone from feed');
  assert.equal((await a.post(`/safety/block/${b.id}`)).body.blocked, false);
  assert.equal((await b.get(`/user/${a.id}/profile`)).status, 200, 'visible again after unblock');
});
