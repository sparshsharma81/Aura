import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';

// config/env.js exits when these are missing. No REDIS_URL: importing creates no connection.
process.env.MONGO_URL ||= 'mongodb://127.0.0.1:27017/test';
process.env.JWT_SECRET ||= 'test-secret';
process.env.CLOUDINARY_CLOUD_NAME ||= 'test';
process.env.CLOUDINARY_API_KEY ||= 'test';
process.env.CLOUDINARY_API_SECRET ||= 'test';
delete process.env.REDIS_URL;

let mod;
before(async () => {
  mod = await import('../utils/redis.js');
});

describe('retryStrategy', () => {
  it('never gives up and is capped', () => {
    for (let times = 1; times <= 10_000; times += 37) {
      const delay = mod.retryStrategy(times);
      assert.equal(typeof delay, 'number', `attempt ${times} must return a number`);
      assert.ok(delay > 0 && delay <= 12_000, `attempt ${times}: ${delay} ms`); // 10 s cap + 20% jitter
    }
  });

  it('backs off exponentially from ~200 ms', () => {
    const median = (t) => [...Array(51)].map(() => mod.retryStrategy(t)).sort((a, b) => a - b)[25];
    assert.ok(median(1) >= 160 && median(1) <= 240);
    assert.ok(median(4) >= 1280 && median(4) <= 1920);
    assert.ok(median(50) >= 8000 && median(50) <= 12_000);
  });
});

describe('reconnectOnError', () => {
  it('reconnects and resends on READONLY', () => {
    assert.equal(mod.reconnectOnError(new Error("READONLY You can't write against a read only replica.")), 2);
  });
  it('reconnects on ECONNRESET', () => {
    assert.equal(mod.reconnectOnError(new Error('read ECONNRESET')), 1);
  });
  it('ignores ordinary command errors', () => {
    assert.equal(mod.reconnectOnError(new Error('WRONGTYPE Operation against a key')), false);
  });
});

describe('buildRedisOptions', () => {
  it('uses TLS with SNI for rediss:// (Upstash)', () => {
    const options = mod.buildRedisOptions('rediss://default:secret@eu1-example-12345.upstash.io:6379');
    assert.deepEqual(options.tls, { servername: 'eu1-example-12345.upstash.io' });
    assert.equal(options.tls.rejectUnauthorized, undefined, 'certificate verification stays on');
  });

  it('no TLS for redis://', () => {
    assert.equal(mod.buildRedisOptions('redis://localhost:6379').tls, undefined);
  });

  it('keeps fail-fast behaviour and keepalive', () => {
    const options = mod.buildRedisOptions('redis://localhost:6379');
    assert.equal(options.enableOfflineQueue, false);
    assert.equal(options.keepAlive, 10_000);
    assert.equal(options.connectTimeout, 10_000);
    assert.equal(options.retryStrategy, mod.retryStrategy);
  });
});

describe('without REDIS_URL', () => {
  it('reports disabled and not ready', () => {
    assert.deepEqual(mod.getRedisState(), { state: 'disabled' });
    assert.equal(mod.isRedisReady(), false);
  });
});
