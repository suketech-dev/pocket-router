import {
  clampNum,
  extractToken,
  getClientIp,
  hashToken,
  safeEqualHex,
  sanitizeText,
  setApiHeaders,
  validateRouterId
} from './_lib/auth.js';
import { checkRateLimit, getRecord, getStorageMode, setRecord } from './_lib/store.js';

const MAX_HISTORY = 24;
const IP_LIMIT = 60;
const IP_WINDOW_SEC = 60;

export default async function handler(req, res) {
  setApiHeaders(res);

  const clientIp = getClientIp(req);
  const ipLimit = await checkRateLimit(`pr:rl:tel:ip:${hashToken(clientIp).slice(0, 16)}`, IP_LIMIT, IP_WINDOW_SEC);
  if (!ipLimit.allowed) {
    res.setHeader('Retry-After', String(ipLimit.retryAfterSec));
    return res.status(429).json({
      ok: false,
      error: 'too_many_requests',
      retryAfterSec: ipLimit.retryAfterSec
    });
  }

  const token = extractToken(req);
  if (!token) {
    return res.status(401).json({ error: 'missing_or_invalid_token' });
  }
  const tokenHash = hashToken(token);

  if (req.method === 'POST') {
    const body = typeof req.body === 'string' ? safeJsonParse(req.body) : req.body;
    if (!body || !validateRouterId(body.routerId)) {
      return res.status(400).json({ error: 'invalid_router_id' });
    }

    const key = `pr:router:${body.routerId}`;
    const existing = await getRecord(key);

    // First push claims the routerId; subsequent pushes must match tokenHash
    if (existing && !safeEqualHex(existing.tokenHash, tokenHash)) {
      return res.status(403).json({ error: 'router_token_mismatch' });
    }

    const sample = {
      ts: Date.now(),
      keepAliveActive: Boolean(body.keepAliveActive),
      batteryPercent: clampNum(body.batteryPercent, 0, 100),
      isCharging: Boolean(body.isCharging),
      networkType: sanitizeText(body.networkType, 24) ?? '—',
      cellularBand: sanitizeText(body.cellularBand, 48),
      dataSimLabel: sanitizeText(body.dataSimLabel, 48),
      dbm: clampNum(body.dbm, -150, 0),
      sinrDb: clampNum(body.sinrDb, -30, 50),
      level: clampNum(body.level, 0, 4) ?? 0,
      latencyMs: clampNum(body.latencyMs, 0, 10000),
      probeStatus: sanitizeText(body.probeStatus, 24) ?? 'checking',
      rxRate: clampNum(body.rxRate, 0, 1e10) ?? 0,
      txRate: clampNum(body.txRate, 0, 1e10) ?? 0,
      sessionTotalBytes: clampNum(body.sessionTotalBytes, 0, 1e13) ?? 0,
      connectedCount: clampNum(body.connectedCount, 0, 256) ?? 0,
      unknownCount: clampNum(body.unknownCount, 0, 256) ?? 0,
      securityScore: clampNum(body.securityScore, 0, 100) ?? 100,
      appVersion: sanitizeText(body.appVersion, 20) ?? 'v4.7.0'
    };

    const prevHistory = Array.isArray(existing?.history) ? existing.history : [];
    const nextHistory = [
      ...prevHistory.slice(-(MAX_HISTORY - 1)),
      {
        ts: sample.ts,
        latencyMs: sample.latencyMs,
        rxRate: sample.rxRate,
        batteryPercent: sample.batteryPercent
      }
    ];

    await setRecord(key, {
      routerId: body.routerId,
      tokenHash,
      updatedAt: sample.ts,
      latest: sample,
      history: nextHistory
    });

    return res.status(200).json({
      ok: true,
      routerId: body.routerId,
      storage: getStorageMode(),
      updatedAt: sample.ts
    });
  }

  if (req.method === 'GET') {
    const routerId = Array.isArray(req.query.routerId) ? req.query.routerId[0] : req.query.routerId;
    if (!validateRouterId(routerId)) {
      return res.status(400).json({ error: 'invalid_router_id' });
    }
    const existing = await getRecord(`pr:router:${routerId}`);
    if (!existing) {
      return res.status(404).json({ error: 'router_not_found' });
    }
    if (!safeEqualHex(existing.tokenHash, tokenHash)) {
      return res.status(403).json({ error: 'forbidden' });
    }
    return res.status(200).json({
      ok: true,
      routerId: existing.routerId,
      storage: getStorageMode(),
      updatedAt: existing.updatedAt,
      latest: existing.latest,
      history: existing.history
    });
  }

  return res.status(405).json({ error: 'method_not_allowed' });
}

function safeJsonParse(raw) {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}
