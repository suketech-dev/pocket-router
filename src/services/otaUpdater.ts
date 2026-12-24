export const CURRENT_APP_VERSION = 'v4.2.1';
export const CURRENT_BUILD_ID = '2026.12.24.3';

export interface OtaPatchInfo {
  version: string;
  build: string;
  minVersion?: string;
  forceUpdate: boolean;
  isForced: boolean;
  forceReason?: string;
  notes?: string;
}

export function parseSemver(ver: string): [number, number, number] {
  const cleaned = ver.trim().replace(/^v/i, '').split('-')[0];
  const parts = cleaned.split('.').map((n) => {
    const parsed = Number.parseInt(n, 10);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
  });
  return [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0];
}

export function compareSemver(a: string, b: string): number {
  const [aMaj, aMin, aPat] = parseSemver(a);
  const [bMaj, bMin, bPat] = parseSemver(b);
  if (aMaj !== bMaj) return aMaj > bMaj ? 1 : -1;
  if (aMin !== bMin) return aMin > bMin ? 1 : -1;
  if (aPat !== bPat) return aPat > bPat ? 1 : -1;
  return 0;
}

export async function checkForOtaPatch(timeoutMs = 5000): Promise<OtaPatchInfo | null> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`/version.json?t=${Date.now()}`, {
      cache: 'no-store',
      signal: controller.signal
    });
    if (!res.ok) return null;
    const data = (await res.json()) as Partial<OtaPatchInfo>;
    if (typeof data.version !== 'string' || typeof data.build !== 'string') {
      return null;
    }

    const isNewer =
      data.version !== CURRENT_APP_VERSION || data.build !== CURRENT_BUILD_ID;
    if (!isNewer) return null;

    const belowMin =
      typeof data.minVersion === 'string' &&
      compareSemver(CURRENT_APP_VERSION, data.minVersion) < 0;
    const forceFlag = Boolean(data.forceUpdate);
    const isForced = forceFlag || belowMin;

    return {
      version: data.version,
      build: data.build,
      minVersion: typeof data.minVersion === 'string' ? data.minVersion : undefined,
      forceUpdate: forceFlag,
      isForced,
      forceReason: typeof data.forceReason === 'string' ? data.forceReason : undefined,
      notes: typeof data.notes === 'string' ? data.notes : undefined
    };
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

export async function applyOtaPatch(): Promise<void> {
  try {
    if ('caches' in window) {
      const keys = await window.caches.keys();
      await Promise.all(keys.map((k) => window.caches.delete(k)));
    }
  } catch {
    // ignore cache clear errors on restricted WebViews
  }
  try {
    const url = new URL(window.location.href);
    url.searchParams.set('_ota', String(Date.now()));
    window.location.replace(url.toString());
  } catch {
    window.location.reload();
  }
}
