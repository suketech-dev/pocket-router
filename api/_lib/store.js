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
  const res = await fetch(base, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(parts)
  });
  if (!res.ok) throw new Error(`redis_http_${res.status}`);
  const data = await res.json();
  return data.result ?? null;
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
