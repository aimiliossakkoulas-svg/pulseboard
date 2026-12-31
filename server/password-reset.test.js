import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import app from './index.js';
import { hashPassword, verifyPassword } from './passwords.js';
import { requestPasswordReset, resetPassword, sendPasswordResetEmail } from './password-reset.js';

const oldPassword = 'old-password-123';
const newPassword = 'new-password-456';

function setEnv(t, values) {
  const original = {};
  for (const [key, value] of Object.entries(values)) {
    original[key] = process.env[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  t.after(() => {
    for (const [key, value] of Object.entries(original)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
}

function email() {
  return `reset-${crypto.randomUUID()}@example.com`;
}

async function post(baseUrl, endpoint, body) {
  return fetch(`${baseUrl}/api/auth/${endpoint}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
}

async function signup(baseUrl, address) {
  const response = await post(baseUrl, 'signup', { name: 'Reset Tester', email: address, password: oldPassword, role: 'Agent' });
  assert.equal(response.status, 201);
  return response.json();
}

test('passwords verify existing SHA-256 hashes and use salted hashes for new passwords', () => {
  const legacy = crypto.createHash('sha256').update(oldPassword).digest('hex');
  assert.equal(verifyPassword(oldPassword, legacy), true);
  assert.equal(verifyPassword('wrong', legacy), false);
  const first = hashPassword(newPassword);
  const second = hashPassword(newPassword);
  assert.match(first, /^scrypt\$[a-f0-9]{32}\$[a-f0-9]{128}$/);
  assert.notEqual(first, second);
  assert.equal(verifyPassword(newPassword, first), true);
  assert.equal(verifyPassword(oldPassword, first), false);
});

test('reset email is sent with an expiring link and does not expose provider failures', async (t) => {
  setEnv(t, { RESEND_API_KEY: 'test-key', EMAIL_FROM: 'PulseBoard <no-reply@example.com>', APP_BASE_URL: 'https://pulseboard.example' });
  const calls = [];
  let providerStatus = 200;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push({ url, options });
    return { ok: providerStatus === 200, status: providerStatus };
  });
  const token = crypto.randomBytes(32).toString('hex');
  await sendPasswordResetEmail({ email: email(), token });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://api.resend.com/emails');
  assert.equal(calls[0].options.headers.Authorization, 'Bearer test-key');
  const payload = JSON.parse(calls[0].options.body);
  assert.equal(payload.from, 'PulseBoard <no-reply@example.com>');
  assert.match(payload.text, new RegExp(`https://pulseboard.example/reset-password\\?token=${token}`));
  assert.match(payload.text, /30 minutes/);
  providerStatus = 500;
  await assert.rejects(sendPasswordResetEmail({ email: email(), token }), /provider returned 500/);
});

test('API hides account existence, replaces tokens, revokes sessions and allows only one reset', async (t) => {
  setEnv(t, { RESEND_API_KEY: 'test-key', EMAIL_FROM: 'no-reply@example.com', APP_BASE_URL: 'https://pulseboard.example' });
  const deliveries = [];
  const original = app.locals.sendPasswordResetEmail;
  app.locals.sendPasswordResetEmail = async (message) => deliveries.push(message);
  const server = app.listen(0);
  t.after(() => {
    app.locals.sendPasswordResetEmail = original;
    server.close();
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const address = email();
  const account = await signup(baseUrl, address);
  const login = await post(baseUrl, 'login', { email: address, password: oldPassword });
  assert.equal(login.status, 200);

  const invalid = await post(baseUrl, 'forgot-password', { email: 'invalid' });
  assert.equal(invalid.status, 400);
  const missing = await post(baseUrl, 'forgot-password', { email: email() });
  const known = await post(baseUrl, 'forgot-password', { email: address.toUpperCase() });
  assert.equal(missing.status, 200);
  assert.equal(known.status, 200);
  assert.deepEqual(await missing.json(), await known.json());
  assert.equal(deliveries.length, 1);
  assert.equal(deliveries[0].email, address);
  assert.match(deliveries[0].token, /^[a-f0-9]{64}$/);

  const second = await post(baseUrl, 'forgot-password', { email: address });
  assert.equal(second.status, 200);
  assert.equal(deliveries.length, 2);
  assert.notEqual(deliveries[0].token, deliveries[1].token);
  const stale = await post(baseUrl, 'reset-password', { token: deliveries[0].token, password: newPassword });
  assert.equal(stale.status, 400);

  const malformed = await post(baseUrl, 'reset-password', { token: 'invalid', password: newPassword });
  assert.equal(malformed.status, 400);
  const short = await post(baseUrl, 'reset-password', { token: deliveries[1].token, password: 'short' });
  assert.equal(short.status, 400);

  const reset = await post(baseUrl, 'reset-password', { token: deliveries[1].token, password: newPassword });
  assert.equal(reset.status, 200);
  const reused = await post(baseUrl, 'reset-password', { token: deliveries[1].token, password: oldPassword });
  assert.equal(reused.status, 400);
  const session = await fetch(`${baseUrl}/api/auth/me`, { headers: { Authorization: `Bearer ${account.token}` } });
  assert.equal(session.status, 401);
  const oldLogin = await post(baseUrl, 'login', { email: address, password: oldPassword });
  assert.equal(oldLogin.status, 401);
  const newLogin = await post(baseUrl, 'login', { email: address, password: newPassword });
  assert.equal(newLogin.status, 200);
});

test('missing email configuration fails explicitly and expired tokens cannot reset passwords', async (t) => {
  setEnv(t, { RESEND_API_KEY: undefined, EMAIL_FROM: undefined });
  const server = app.listen(0);
  t.after(() => server.close());
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const unavailable = await post(baseUrl, 'forgot-password', { email: email() });
  assert.equal(unavailable.status, 503);
  assert.match((await unavailable.json()).error, /not available/);

  const address = email();
  await signup(baseUrl, address);
  t.mock.timers.enable({ apis: ['Date'], now: new Date() });
  const token = await requestPasswordReset(address);
  t.mock.timers.tick(31 * 60 * 1000);
  assert.equal(await resetPassword(token, newPassword), false);
});

test('an email delivery failure does not invalidate a previous reset link', async (t) => {
  setEnv(t, { RESEND_API_KEY: 'test-key', EMAIL_FROM: 'no-reply@example.com', APP_BASE_URL: 'https://pulseboard.example' });
  const deliveries = [];
  const original = app.locals.sendPasswordResetEmail;
  app.locals.sendPasswordResetEmail = async (message) => {
    deliveries.push(message);
    throw new Error('simulated delivery failure');
  };
  const server = app.listen(0);
  t.after(() => {
    app.locals.sendPasswordResetEmail = original;
    server.close();
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const address = email();
  await signup(baseUrl, address);
  const previous = await requestPasswordReset(address);

  const failed = await post(baseUrl, 'forgot-password', { email: address });
  assert.equal(failed.status, 503);
  assert.equal(deliveries.length, 1);
  assert.equal(await resetPassword(deliveries[0].token, newPassword), false);
  assert.equal(await resetPassword(previous, newPassword), true);
});
