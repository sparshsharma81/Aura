/**
 * Mixed-workload load test: VUs browse like users (feed, next page, posts, comments, profile),
 * like/unlike, comment and send messages, while a share of VUs keep real Socket.IO connections
 * open and count the realtime events they receive.
 *
 *   docker run --rm -v "<repo>/load:/scripts" -v "<repo>/bench/results:/results" \
 *     -e BASE=http://host.docker.internal:5055 -e VUS=100 -e LABEL=4-k6-100 \
 *     grafana/k6 run /scripts/k6-social.js
 *
 * Requires the seeded data set (scripts/seed.js): logs in as user01..user50 in setup().
 */
import { check, sleep } from 'k6';
import http from 'k6/http';
import { Counter } from 'k6/metrics';
import ws from 'k6/ws';

const BASE = __ENV.BASE || 'http://host.docker.internal:5055';
const VUS = Number(__ENV.VUS || 50);
const DURATION = __ENV.DURATION || '60s';
const SOCKET_VUS = Math.max(1, Math.round(VUS * Number(__ENV.SOCKET_SHARE || 0.2)));
const LABEL = __ENV.LABEL || `k6-${VUS}`;
const SEED_USERS = 50;

const socketConnected = new Counter('socket_connected');
const socketRejected = new Counter('socket_rejected');
const socketNewMessages = new Counter('socket_new_message_events');

const ENDPOINTS = ['feed', 'feed_next', 'post', 'comments', 'profile', 'like', 'comment', 'message'];

export const options = {
  setupTimeout: '120s',
  summaryTrendStats: ['avg', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'],
  scenarios: {
    browse: { executor: 'constant-vus', exec: 'browse', vus: VUS, duration: DURATION },
    sockets: { executor: 'constant-vus', exec: 'socket', vus: SOCKET_VUS, duration: DURATION },
  },
  // Always-true thresholds: they make k6 report these tagged sub-metrics (setup() excluded).
  thresholds: Object.assign(
    {
      'http_reqs{scenario:browse}': ['count>=0'],
      'http_req_duration{scenario:browse}': ['p(95)>=0'],
      'http_req_failed{scenario:browse}': ['rate>=0'],
    },
    ...ENDPOINTS.map((name) => ({ [`http_req_duration{name:${name}}`]: ['p(95)>=0'] })),
  ),
};

export function setup() {
  const users = [];
  for (let i = 1; i <= SEED_USERS; i += 1) {
    const n = String(i).padStart(2, '0');
    const res = http.post(
      `${BASE}/api/v1/user/login`,
      JSON.stringify({ email: `user${n}@example.test`, password: 'Password123!' }),
      { headers: { 'Content-Type': 'application/json' }, tags: { name: 'setup' } },
    );
    if (res.status !== 200) throw new Error(`login user${n}: ${res.status}`);
    users.push({ id: res.json('user._id'), cookie: `token=${res.cookies.token[0].value}` });
  }
  return { users };
}

const think = () => sleep(0.5 + Math.random());
const pick = (list) => list[Math.floor(Math.random() * list.length)];

export function browse(data) {
  const me = data.users[(__VU - 1) % data.users.length];
  const headers = { cookie: me.cookie, 'Accept-Encoding': 'gzip' };
  const get = (path, name) => http.get(`${BASE}${path}`, { headers, tags: { name } });
  const post = (path, body, name) =>
    http.post(`${BASE}${path}`, JSON.stringify(body), {
      headers: { ...headers, 'Content-Type': 'application/json' },
      tags: { name },
    });

  let res = get('/api/v1/post/all', 'feed');
  check(res, { 'feed 200': (r) => r.status === 200 });
  if (res.status !== 200) return think();
  let posts = res.json('posts') || [];
  const next = res.json('nextCursor');
  think();

  if (next) {
    // `cursor` for the current API, `before` for the baseline API (whose cursor was a post id).
    const c = encodeURIComponent(next);
    res = get(`/api/v1/post/all?cursor=${c}&before=${c}`, 'feed_next');
    if (res.status === 200) posts = posts.concat(res.json('posts') || []);
    think();
  }
  if (!posts.length) return think();

  for (let k = 0; k < 2; k += 1) {
    const p = pick(posts);
    check(get(`/api/v1/post/${p._id}`, 'post'), { 'post 200': (r) => r.status === 200 });
    get(`/api/v1/post/${p._id}/comment/all`, 'comments');
    think();
    if (Math.random() < 0.3) {
      const liked = (p.likes || []).indexOf(me.id) !== -1;
      get(`/api/v1/post/${p._id}/${liked ? 'dislike' : 'like'}`, 'like');
    }
    if (Math.random() < 0.1)
      post(`/api/v1/post/${p._id}/comment`, { text: 'k6 load test comment' }, 'comment');
  }

  get(`/api/v1/user/${pick(posts).author._id}/profile`, 'profile');
  think();

  if (Math.random() < 0.2) {
    const to = pick(data.users);
    if (to.id !== me.id) post(`/api/v1/message/send/${to.id}`, { textMessage: 'hi from k6' }, 'message');
  }
  think();
}

/** A Socket.IO client over raw WebSocket (Engine.IO v4 framing), reconnecting every 20 s. */
export function socket(data) {
  const me = data.users[(__VU - 1) % data.users.length];
  const url = `${BASE.replace(/^http/, 'ws')}/socket.io/?EIO=4&transport=websocket`;
  const res = ws.connect(url, { headers: { cookie: me.cookie } }, (s) => {
    s.on('message', (msg) => {
      if (msg === '2') return s.send('3'); // ping -> pong
      if (msg[0] === '0') return s.send('40'); // engine open -> connect to the "/" namespace
      if (msg.startsWith('40')) return socketConnected.add(1);
      if (msg.startsWith('44')) {
        socketRejected.add(1);
        return s.close();
      }
      if (msg.startsWith('42["newMessage"')) socketNewMessages.add(1);
      return undefined;
    });
    s.setTimeout(() => s.close(), 20000);
  });
  check(res, { 'socket upgraded (101)': (r) => r && r.status === 101 });
}

const pickMetric = (metrics, name) => (metrics[name] ? metrics[name].values : null);

export function handleSummary(data) {
  const m = data.metrics;
  const browseReqs = pickMetric(m, 'http_reqs{scenario:browse}');
  const browseDur = pickMetric(m, 'http_req_duration{scenario:browse}');
  const browseFail = pickMetric(m, 'http_req_failed{scenario:browse}');
  const result = {
    label: LABEL,
    base: BASE,
    vus: VUS,
    socketVus: SOCKET_VUS,
    duration: DURATION,
    http: {
      requests: browseReqs && browseReqs.count,
      rps: browseReqs && browseReqs.rate,
      avgMs: browseDur && browseDur.avg,
      p95Ms: browseDur && browseDur['p(95)'],
      p99Ms: browseDur && browseDur['p(99)'],
      errorRate: browseFail && browseFail.rate,
    },
    endpoints: Object.fromEntries(
      ENDPOINTS.map((name) => {
        const v = pickMetric(m, `http_req_duration{name:${name}}`);
        return [name, v && { avgMs: v.avg, p95Ms: v['p(95)'] }];
      }),
    ),
    sockets: {
      connected: (pickMetric(m, 'socket_connected') || {}).count || 0,
      rejected: (pickMetric(m, 'socket_rejected') || {}).count || 0,
      newMessageEvents: (pickMetric(m, 'socket_new_message_events') || {}).count || 0,
    },
    iterations: (pickMetric(m, 'iterations') || {}).count,
  };
  const h = result.http;
  const line = `[k6] ${LABEL}: ${VUS} VUs, ${h.requests} req, ${h.rps.toFixed(1)} req/s, avg ${h.avgMs.toFixed(1)} ms, p95 ${h.p95Ms.toFixed(1)} ms, errors ${(h.errorRate * 100).toFixed(2)}%, sockets ${result.sockets.connected} connected / ${result.sockets.rejected} rejected, ${result.sockets.newMessageEvents} newMessage events\n`;
  return { stdout: line, [`/results/${LABEL}.json`]: JSON.stringify(result, null, 2) };
}
