const TTL_SECONDS = 86400; // 24h retention

function getMem() {
  if (!globalThis.__prFullServiceStore) {
    globalThis.__prFullServiceStore = new Map();
  }
  return globalThis.__prFullServiceStore;
}

export function getStorageMode() {
  return process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN
    ? 'redis'
    : 'memory';
}

async function redisCommand(parts) {
  const base = process.env.UPSTASH_REDIS_REST_URL.replace(/\/$/, '');
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4000);
  try {
    const res = await fetch(base, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(parts),
      signal: controller.signal
    });
    if (!res.ok) throw new Error(`redis_http_${res.status}`);
    const data = await res.json();
    return data.result ?? null;
  } finally {
    clearTimeout(timer);
  }
}

export async function getRecord(key) {
  if (getStorageMode() === 'redis') {
    const raw = await redisCommand(['GET', key]);
    if (!raw) return null;
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }
  const entry = getMem().get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    getMem().delete(key);
    return null;
  }
  return entry.value;
}

export async function setRecord(key, value, ttlSec = TTL_SECONDS) {
  if (getStorageMode() === 'redis') {
    await redisCommand(['SET', key, JSON.stringify(value), 'EX', String(ttlSec)]);
    return;
  }
  const mem = getMem();
  if (mem.size > 500) {
    const oldestKey = mem.keys().next().value;
    if (oldestKey) mem.delete(oldestKey);
  }
  mem.set(key, { value, expiresAt: Date.now() + ttlSec * 1000 });
}

/**
 * Fixed-window rate limiter backed by Upstash Redis (INCR + EXPIRE) or in-memory Map fallback.
 * Returns { allowed, count, retryAfterSec }.
 */
export async function checkRateLimit(key, limit, windowSec) {
  const safeLimit = Math.max(1, Math.floor(limit));
  const safeWindow = Math.max(1, Math.floor(windowSec));

  if (getStorageMode() === 'redis') {
    const count = Number(await redisCommand(['INCR', key])) || 1;
    let ttl = safeWindow;
    if (count === 1) {
      await redisCommand(['EXPIRE', key, String(safeWindow)]);
    } else {
      const currentTtl = Number(await redisCommand(['TTL', key]));
      if (!Number.isFinite(currentTtl) || currentTtl < 0) {
        // Recover from a missed EXPIRE so rate-limit keys never lock permanently
        await redisCommand(['EXPIRE', key, String(safeWindow)]);
      } else {
        ttl = Math.max(1, currentTtl);
      }
    }
    return {
      allowed: count <= safeLimit,
      count,
      retryAfterSec: ttl
    };
  }

  const mem = getMem();
  const now = Date.now();
  const entry = mem.get(key);
  if (!entry || now > entry.expiresAt) {
    if (mem.size > 1000) {
      const oldestKey = mem.keys().next().value;
      if (oldestKey) mem.delete(oldestKey);
    }
    mem.set(key, { value: 1, expiresAt: now + safeWindow * 1000 });
    return { allowed: true, count: 1, retryAfterSec: safeWindow };
  }

  const nextCount = (typeof entry.value === 'number' ? entry.value : 0) + 1;
  entry.value = nextCount;
  mem.set(key, entry);
  const retryAfterSec = Math.max(1, Math.ceil((entry.expiresAt - now) / 1000));
  return {
    allowed: nextCount <= safeLimit,
    count: nextCount,
    retryAfterSec
  };
}
