export interface CloudCredentials {
  routerId: string;
  token: string;
  syncEnabled: boolean;
}

export interface ServiceHealth {
  ok: boolean;
  service: string;
  version: string;
  build: string;
  storage: 'redis' | 'memory';
  webhookConfigured: boolean;
  serverTime: number;
}

export interface CloudTelemetryPayload {
  routerId: string;
  keepAliveActive: boolean;
  batteryPercent: number | null;
  isCharging: boolean;
  networkType: string;
  cellularBand: string | null;
  dataSimLabel: string | null;
  dbm: number | null;
  sinrDb: number | null;
  level: number;
  latencyMs: number | null;
  probeStatus: string;
  rxRate: number;
  txRate: number;
  sessionTotalBytes: number;
  connectedCount: number;
  unknownCount: number;
  securityScore: number;
  appVersion: string;
}

export interface RemoteTelemetryResponse {
  ok: boolean;
  routerId: string;
  storage: 'redis' | 'memory';
  updatedAt: number;
  latest: CloudTelemetryPayload & { ts: number };
  history: Array<{
    ts: number;
    latencyMs: number | null;
    rxRate: number;
    batteryPercent: number | null;
  }>;
}

const CLOUD_STORAGE_KEY = 'pocket_router_cloud_v1';
const ROUTER_ID_RE = /^PR-[A-F0-9]{6,12}$/;

function randomHex(byteCount: number): string {
  const bytes = new Uint8Array(byteCount);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function createFreshCredentials(syncEnabled = false): CloudCredentials {
  return {
    routerId: `PR-${randomHex(4).toUpperCase()}`,
    token: randomHex(20),
    syncEnabled
  };
}

export function loadCloudCredentials(): CloudCredentials {
  try {
    const raw = localStorage.getItem(CLOUD_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<CloudCredentials>;
      if (
        typeof parsed.routerId === 'string' &&
        ROUTER_ID_RE.test(parsed.routerId) &&
        typeof parsed.token === 'string' &&
        parsed.token.length >= 16
      ) {
        return {
          routerId: parsed.routerId,
          token: parsed.token,
          syncEnabled: Boolean(parsed.syncEnabled)
        };
      }
    }
  } catch {
    // ignore storage errors
  }
  const fresh = createFreshCredentials(false);
  saveCloudCredentials(fresh);
  return fresh;
}

export function saveCloudCredentials(creds: CloudCredentials): void {
  try {
    localStorage.setItem(CLOUD_STORAGE_KEY, JSON.stringify(creds));
  } catch {
    // ignore
  }
}

export function buildRemoteMonitorUrl(creds: CloudCredentials): string {
  return `${window.location.origin}/?monitor=${encodeURIComponent(creds.routerId)}#token=${encodeURIComponent(creds.token)}`;
}

export function parseRemoteMonitorFromUrl(): { routerId: string; token: string } | null {
  try {
    const params = new URLSearchParams(window.location.search);
    const routerId = params.get('monitor');
    if (!routerId || !ROUTER_ID_RE.test(routerId)) return null;
    const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    const token = hashParams.get('token');
    if (!token || token.length < 16) return null;
    return { routerId, token };
  } catch {
    return null;
  }
}

export async function fetchServiceHealth(timeoutMs = 4500): Promise<ServiceHealth | null> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`/api/health?t=${Date.now()}`, {
      cache: 'no-store',
      signal: controller.signal
    });
    if (!res.ok) return null;
    return (await res.json()) as ServiceHealth;
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

async function safeParseJson<T>(res: Response): Promise<T | null> {
  try {
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export async function pushTelemetryHeartbeat(
  creds: CloudCredentials,
  payload: CloudTelemetryPayload,
  timeoutMs = 6000
): Promise<{ ok: boolean; storage?: 'redis' | 'memory'; updatedAt?: number; error?: string }> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch('/api/telemetry', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-router-token': creds.token
      },
      body: JSON.stringify(payload),
      signal: controller.signal
    });
    const data = await safeParseJson<{
      ok?: boolean;
      storage?: 'redis' | 'memory';
      updatedAt?: number;
      error?: string;
    }>(res);
    if (!res.ok || !data?.ok) {
      return { ok: false, error: data?.error ?? `HTTP ${res.status}` };
    }
    return { ok: true, storage: data.storage, updatedAt: data.updatedAt };
  } catch (err) {
    const isAbort = err instanceof DOMException && err.name === 'AbortError';
    return { ok: false, error: isAbort ? 'timeout' : 'network_error' };
  } finally {
    window.clearTimeout(timer);
  }
}

export async function fetchRemoteTelemetry(
  routerId: string,
  token: string,
  timeoutMs = 6000
): Promise<RemoteTelemetryResponse | null> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`/api/telemetry?routerId=${encodeURIComponent(routerId)}&t=${Date.now()}`, {
      cache: 'no-store',
      headers: { 'x-router-token': token },
      signal: controller.signal
    });
    if (!res.ok) return null;
    return await safeParseJson<RemoteTelemetryResponse>(res);
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

export async function sendCloudAlert(
  creds: CloudCredentials,
  event: 'intruder_detected' | 'quota_exceeded' | 'battery_low' | 'test_alert',
  detail: string,
  timeoutMs = 6500
): Promise<{ ok: boolean; delivered?: boolean; reason?: string }> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch('/api/alerts', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-router-token': creds.token
      },
      body: JSON.stringify({ routerId: creds.routerId, event, detail }),
      signal: controller.signal
    });
    const data = await safeParseJson<{
      ok?: boolean;
      delivered?: boolean;
      reason?: string;
      error?: string;
    }>(res);
    return {
      ok: Boolean(res.ok && data?.ok),
      delivered: data?.delivered,
      reason: data?.reason ?? data?.error ?? (!res.ok ? `HTTP ${res.status}` : undefined)
    };
  } catch (err) {
    const isAbort = err instanceof DOMException && err.name === 'AbortError';
    return { ok: false, reason: isAbort ? 'timeout' : 'network_error' };
  } finally {
    window.clearTimeout(timer);
  }
}
