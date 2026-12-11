import assert from 'node:assert/strict';
import { afterEach, before, describe, it } from 'node:test';

// config/env.js exits when these are missing; the test never connects to anything.
process.env.MONGO_URL ||= 'mongodb://127.0.0.1:27017/test';
process.env.JWT_SECRET ||= 'test-secret';
process.env.CLOUDINARY_CLOUD_NAME ||= 'test';
process.env.CLOUDINARY_API_KEY ||= 'test';
process.env.CLOUDINARY_API_SECRET ||= 'test';

let login;
let User;
let originalFindOne;
let findOneCalls;

const fakeRes = () => {
  const res = { statusCode: 200, body: undefined };
  res.status = (code) => Object.assign(res, { statusCode: code });
  res.json = (body) => Object.assign(res, { body });
  res.cookie = () => res;
  return res;
};

before(async () => {
  ({ login } = await import('../controllers/user.controller.js'));
  ({ User } = await import('../models/user.model.js'));
  originalFindOne = User.findOne;
});

const stubFindOne = (result = null) => {
  findOneCalls = [];
  User.findOne = (filter) => {
    findOneCalls.push(filter);
    return Promise.resolve(result);
  };
};

afterEach(() => {
  User.findOne = originalFindOne;
});

describe('POST /api/v1/user/login: NoSQL operator injection', () => {
  const injected = [
    { email: { $gt: '' }, password: 'Password123!' },
    { email: { $ne: null }, password: 'Password123!' },
    { email: { $regex: '.*' }, password: 'Password123!' },
    { email: 'user@example.com', password: { $gt: '' } },
    { email: ['user@example.com'], password: 'x' },
  ];

  for (const body of injected) {
    it(`rejects ${JSON.stringify(body)} without querying the database`, async () => {
      stubFindOne({ _id: 'someone', password: 'irrelevant' });
      const res = fakeRes();
      await login({ body }, res);
      assert.ok([400, 401].includes(res.statusCode), `expected 400/401, got ${res.statusCode}`);
      assert.equal(res.body.success, false);
      assert.equal(findOneCalls.length, 0, 'the payload must not reach User.findOne');
    });
  }

  it('rejects a missing body', async () => {
    stubFindOne();
    const res = fakeRes();
    await login({ body: undefined }, res);
    assert.equal(res.statusCode, 400);
  });

  it('still looks up normal string credentials (unknown user -> 401)', async () => {
    stubFindOne(null);
    const res = fakeRes();
    await login({ body: { email: 'nobody@example.com', password: 'whatever' } }, res);
    assert.equal(res.statusCode, 401);
    assert.deepEqual(findOneCalls, [{ email: 'nobody@example.com' }]);
  });
});
