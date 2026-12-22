import type { ProbeResult } from '../types/router';

const ENDPOINTS = [
  'https://www.google.com/generate_204',
  'https://1.1.1.1/cdn-cgi/trace'
];

const TIMEOUT_MS = 3000;
export const HIGH_LATENCY_MS = 250;

async function fetchRtt(url: string): Promise<number> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), TIMEOUT_MS);
  const start = performance.now();

  try {
    await fetch(`${url}?t=${Date.now()}`, {
      method: 'GET',
      mode: 'no-cors',
      cache: 'no-store',
      signal: controller.signal
    });
    return Math.max(1, Math.round(performance.now() - start));
  } finally {
    window.clearTimeout(timer);
  }
}

export async function probeInternetHealth(): Promise<ProbeResult> {
  if (!navigator.onLine) {
    return {
      status: 'offline',
      latencyMs: null,
      checkedAt: Date.now(),
      error: 'ไม่มีการเชื่อมต่อเครือข่าย'
    };
  }

  let lastError = '';
  for (const url of ENDPOINTS) {
    try {
      const latencyMs = await fetchRtt(url);
      return {
        status: latencyMs >= HIGH_LATENCY_MS ? 'high_latency' : 'online',
        latencyMs,
        checkedAt: Date.now()
      };
    } catch (err) {
      lastError = err instanceof Error ? err.message : 'Timeout';
    }
  }

  return {
    status: 'offline',
    latencyMs: null,
    checkedAt: Date.now(),
    error: lastError || 'เชื่อมต่อไม่สำเร็จ'
  };
}
