import {
  extractToken,
  getClientIp,
  hashToken,
  isSafeHttpsUrl,
  safeEqualHex,
  sanitizeText,
  setApiHeaders,
  validateRouterId
} from './_lib/auth.js';
import { checkRateLimit, getRecord, setRecord } from './_lib/store.js';

const COOLDOWN_SEC = 300; // 5 min per event type per router
const TEST_ALERT_COOLDOWN_SEC = 60; // 1 min cooldown for test_alert (no bypass)
const IP_LIMIT = 10;
const IP_WINDOW_SEC = 60;
const ROUTER_LIMIT = 6;
const ROUTER_WINDOW_SEC = 300;
const ALLOWED_EVENTS = new Set(['intruder_detected', 'quota_exceeded', 'battery_low', 'test_alert']);

export default async function handler(req, res) {
  setApiHeaders(res);
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'method_not_allowed' });
  }

  // 1. Per-IP rate limit before parsing/store lookups
  const clientIp = getClientIp(req);
  const ipLimit = await checkRateLimit(`pr:rl:alerts:ip:${hashToken(clientIp).slice(0, 16)}`, IP_LIMIT, IP_WINDOW_SEC);
  if (!ipLimit.allowed) {
    res.setHeader('Retry-After', String(ipLimit.retryAfterSec));
    return res.status(429).json({
      ok: false,
      error: 'too_many_requests',
      retryAfterSec: ipLimit.retryAfterSec
    });
  }

  // 2. Require valid router token
  const token = extractToken(req);
  if (!token) {
    return res.status(401).json({ error: 'missing_or_invalid_token' });
  }

  const body = typeof req.body === 'string' ? safeJsonParse(req.body) : req.body;
  if (!body || !validateRouterId(body.routerId) || !ALLOWED_EVENTS.has(body.event)) {
    return res.status(400).json({ error: 'invalid_alert_payload' });
  }

  // 3. Reject UNKNOWN routerId (must already be registered via /api/telemetry) & verify token
  const routerRecord = await getRecord(`pr:router:${body.routerId}`);
  if (!routerRecord) {
    return res.status(404).json({ ok: false, error: 'unknown_router_id' });
  }
  if (!safeEqualHex(routerRecord.tokenHash, hashToken(token))) {
    return res.status(403).json({ ok: false, error: 'forbidden' });
  }

  // 4. Per-router rate limit across all event types
  const routerLimit = await checkRateLimit(`pr:rl:alerts:r:${body.routerId}`, ROUTER_LIMIT, ROUTER_WINDOW_SEC);
  if (!routerLimit.allowed) {
    res.setHeader('Retry-After', String(routerLimit.retryAfterSec));
    return res.status(429).json({
      ok: false,
      error: 'too_many_requests',
      retryAfterSec: routerLimit.retryAfterSec
    });
  }

  const webhookUrl = process.env.ALERT_WEBHOOK_URL;
  if (!webhookUrl) {
    return res.status(200).json({ ok: true, delivered: false, reason: 'webhook_not_configured' });
  }
  if (!isSafeHttpsUrl(webhookUrl)) {
    return res.status(500).json({ ok: false, error: 'invalid_webhook_configuration' });
  }

  // 5. Enforce cooldown on ALL events (including test_alert)
  const cooldownKey = `pr:alert:${body.routerId}:${body.event}`;
  const recent = await getRecord(cooldownKey);
  if (recent) {
    return res.status(200).json({ ok: true, delivered: false, reason: 'cooldown_active' });
  }

  const detail = sanitizeText(body.detail, 180) ?? body.event;
  const text = `[Pocket Router ${body.routerId}] ${body.event}: ${detail}`;
  const cooldownSec = body.event === 'test_alert' ? TEST_ALERT_COOLDOWN_SEC : COOLDOWN_SEC;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const hookRes = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: text, text }),
      signal: controller.signal
    });
    if (!hookRes.ok) {
      return res.status(502).json({ ok: false, error: 'webhook_delivery_failed' });
    }
    await setRecord(cooldownKey, { ts: Date.now() }, cooldownSec);
    return res.status(200).json({ ok: true, delivered: true });
  } catch (err) {
    const isTimeout = err && err.name === 'AbortError';
    return res.status(isTimeout ? 504 : 502).json({
      ok: false,
      error: isTimeout ? 'webhook_timeout' : 'webhook_network_error'
    });
  } finally {
    clearTimeout(timer);
  }
}

function safeJsonParse(raw) {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}
