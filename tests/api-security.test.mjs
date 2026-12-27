import test from 'node:test';
import assert from 'node:assert/strict';
import alertsHandler from '../api/alerts.js';
import telemetryHandler from '../api/telemetry.js';

function makeRes() {
  const headers = {};
  return {
    statusCode: 200,
    headers,
    body: null,
    setHeader(k, v) { headers[k] = v; },
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; return this; },
    end() { return this; }
  };
}

test('alerts API rejects unknown routerId without calling webhook', async () => {
  let calls = 0;
  globalThis.fetch = async () => { calls += 1; return { ok: true, status: 200, text: async () => 'ok' }; };
  process.env.ALERT_WEBHOOK_URL = 'https://hooks.example.com/test';

  const res = makeRes();
  await alertsHandler({
    method: 'POST',
    headers: { 'x-forwarded-for': '198.51.100.10', 'x-router-token': 'tok_1234567890abcdef' },
    body: { routerId: 'PR-DEAD0001', event: 'intruder_detected', detail: 'spam' }
  }, res);

  assert.equal(res.statusCode, 404);
  assert.equal(res.body.error, 'unknown_router_id');
  assert.equal(calls, 0);
});

test('alerts API verifies token, enforces test_alert cooldown, and rate limits IP', async () => {
  let calls = 0;
  globalThis.fetch = async () => { calls += 1; return { ok: true, status: 200, text: async () => 'ok' }; };
  process.env.ALERT_WEBHOOK_URL = 'https://hooks.example.com/test';

  const routerId = 'PR-CAFE1234';
  const token = 'tok_valid_1234567890abcdef';

  const regRes = makeRes();
  await telemetryHandler({
    method: 'POST',
    headers: { 'x-forwarded-for': '198.51.100.11', 'x-router-token': token },
    body: { routerId, networkType: '5G NSA', batteryPercent: 80 }
  }, regRes);
  assert.equal(regRes.statusCode, 200);

  const badTokRes = makeRes();
  await alertsHandler({
    method: 'POST',
    headers: { 'x-forwarded-for': '198.51.100.11', 'x-router-token': 'tok_wrong_1234567890abcdef' },
    body: { routerId, event: 'intruder_detected', detail: 'bad token' }
  }, badTokRes);
  assert.equal(badTokRes.statusCode, 403);
  assert.equal(calls, 0);

  const okRes = makeRes();
  await alertsHandler({
    method: 'POST',
    headers: { 'x-forwarded-for': '198.51.100.12', 'x-router-token': token },
    body: { routerId, event: 'test_alert', detail: 'first' }
  }, okRes);
  assert.equal(okRes.statusCode, 200);
  assert.equal(okRes.body.delivered, true);
  assert.equal(calls, 1);

  const coolRes = makeRes();
  await alertsHandler({
    method: 'POST',
    headers: { 'x-forwarded-for': '198.51.100.12', 'x-router-token': token },
    body: { routerId, event: 'test_alert', detail: 'second' }
  }, coolRes);
  assert.equal(coolRes.statusCode, 200);
  assert.equal(coolRes.body.reason, 'cooldown_active');
  assert.equal(calls, 1);

  let hit429 = false;
  for (let i = 0; i < 12; i++) {
    const r = makeRes();
    await alertsHandler({
      method: 'POST',
      headers: { 'x-forwarded-for': '198.51.100.99', 'x-router-token': 'tok_spam_1234567890abcdef' },
      body: { routerId: 'PR-BEEF9999', event: 'intruder_detected', detail: 'spam' }
    }, r);
    if (r.statusCode === 429) {
      hit429 = true;
      assert.ok(Number(r.headers['Retry-After']) > 0);
      break;
    }
  }
  assert.equal(hit429, true);
  assert.equal(calls, 1);
});

test('alerts API returns 504 webhook_timeout on AbortError', async () => {
  const routerId = 'PR-AB00CD12';
  const token = 'tok_timeout_1234567890abcdef';
  process.env.ALERT_WEBHOOK_URL = 'https://hooks.example.com/slow';

  const regRes = makeRes();
  await telemetryHandler({
    method: 'POST',
    headers: { 'x-forwarded-for': '198.51.100.55', 'x-router-token': token },
    body: { routerId, networkType: '5G NSA', batteryPercent: 90 }
  }, regRes);
  assert.equal(regRes.statusCode, 200);

  globalThis.fetch = async () => {
    const e = new Error('aborted');
    e.name = 'AbortError';
    throw e;
  };
  const res = makeRes();
  await alertsHandler({
    method: 'POST',
    headers: { 'x-forwarded-for': '198.51.100.56', 'x-router-token': token },
    body: { routerId, event: 'intruder_detected', detail: 'timeout test' }
  }, res);
  assert.equal(res.statusCode, 504);
  assert.equal(res.body.error, 'webhook_timeout');
});
