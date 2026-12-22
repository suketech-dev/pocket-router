import {
  extractToken,
  hashToken,
  safeEqualHex,
  sanitizeText,
  setApiHeaders,
  validateRouterId
} from './_lib/auth.js';
import { getRecord, setRecord } from './_lib/store.js';

const COOLDOWN_SEC = 300; // 5 min per event type per router
const ALLOWED_EVENTS = new Set(['intruder_detected', 'quota_exceeded', 'battery_low', 'test_alert']);

export default async function handler(req, res) {
  setApiHeaders(res);
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'method_not_allowed' });
  }

  const token = extractToken(req);
  if (!token) {
    return res.status(401).json({ error: 'missing_or_invalid_token' });
  }

  const body = typeof req.body === 'string' ? safeJsonParse(req.body) : req.body;
  if (!body || !validateRouterId(body.routerId) || !ALLOWED_EVENTS.has(body.event)) {
    return res.status(400).json({ error: 'invalid_alert_payload' });
  }

  const routerRecord = await getRecord(`pr:router:${body.routerId}`);
  if (routerRecord && !safeEqualHex(routerRecord.tokenHash, hashToken(token))) {
    return res.status(403).json({ error: 'forbidden' });
  }

  const webhookUrl = process.env.ALERT_WEBHOOK_URL;
  if (!webhookUrl) {
    return res.status(200).json({ ok: true, delivered: false, reason: 'webhook_not_configured' });
  }

  const cooldownKey = `pr:alert:${body.routerId}:${body.event}`;
  const recent = await getRecord(cooldownKey);
  if (recent && body.event !== 'test_alert') {
    return res.status(200).json({ ok: true, delivered: false, reason: 'cooldown_active' });
  }

  const detail = sanitizeText(body.detail, 180) ?? body.event;
  const text = `[Pocket Router ${body.routerId}] ${body.event}: ${detail}`;

  try {
    const hookRes = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: text, text })
    });
    if (!hookRes.ok) {
      return res.status(502).json({ ok: false, error: 'webhook_delivery_failed' });
    }
    await setRecord(cooldownKey, { ts: Date.now() }, COOLDOWN_SEC);
    return res.status(200).json({ ok: true, delivered: true });
  } catch {
    return res.status(502).json({ ok: false, error: 'webhook_network_error' });
  }
}

function safeJsonParse(raw) {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}
