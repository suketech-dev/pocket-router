import crypto from 'node:crypto';

export const ROUTER_ID_RE = /^PR-[A-F0-9]{6,12}$/;

export function setApiHeaders(res) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
}

export function hashToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

export function safeEqualHex(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) {
    return false;
  }
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  return crypto.timingSafeEqual(bufA, bufB);
}

export function extractToken(req) {
  const header = req.headers['x-router-token'] || req.headers.authorization || '';
  const raw = Array.isArray(header) ? header[0] : String(header);
  const cleaned = raw.startsWith('Bearer ') ? raw.slice(7).trim() : raw.trim();
  return cleaned.length >= 16 && cleaned.length <= 128 ? cleaned : null;
}

export function getClientIp(req) {
  const fwd = req.headers?.['x-forwarded-for'];
  if (fwd) {
    const first = (Array.isArray(fwd) ? fwd[0] : String(fwd)).split(',')[0]?.trim();
    if (first) return first.slice(0, 64);
  }
  const realIp = req.headers?.['x-real-ip'];
  if (realIp) {
    const ip = (Array.isArray(realIp) ? realIp[0] : String(realIp)).trim();
    if (ip) return ip.slice(0, 64);
  }
  return req.socket?.remoteAddress ? String(req.socket.remoteAddress).slice(0, 64) : 'unknown';
}

export function isSafeHttpsUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return false;
  try {
    const parsed = new URL(rawUrl.trim());
    return parsed.protocol === 'https:' && Boolean(parsed.hostname);
  } catch {
    return false;
  }
}

export function validateRouterId(id) {
  return typeof id === 'string' && ROUTER_ID_RE.test(id);
}

export function clampNum(val, min, max) {
  if (typeof val !== 'number' || !Number.isFinite(val)) return null;
  return Math.min(max, Math.max(min, val));
}

export function sanitizeText(val, maxLen = 64) {
  if (typeof val !== 'string') return null;
  const trimmed = val.trim().replace(/[\x00-\x1F\x7F]/g, '');
  return trimmed ? trimmed.slice(0, maxLen) : null;
}

export function safeJsonParse(raw) {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}
