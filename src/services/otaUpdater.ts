export const CURRENT_APP_VERSION = 'v4.6.0';
export const CURRENT_BUILD_ID = '2026.12.24.10';
export const ALWAYS_FORCE_UPDATE = true;

export interface OtaPatchInfo {
  version: string;
  build: string;
  minVersion?: string;
  forceUpdate: boolean;
  isForced: boolean;
  forceReason?: string;
  notes?: string;
}

export type OtaCheckResult =
  | { status: 'update'; patch: OtaPatchInfo }
  | { status: 'up_to_date' }
  | { status: 'error'; reason: 'offline' | 'http' | 'invalid' | 'network' };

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

export async function checkForOtaPatchDetailed(timeoutMs = 5000): Promise<OtaCheckResult> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { status: 'error', reason: 'offline' };
  }

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`/version.json?t=${Date.now()}`, {
      cache: 'no-store',
      signal: controller.signal
    });
    if (!res.ok) {
      return { status: 'error', reason: 'http' };
    }
    const data = (await res.json()) as Partial<OtaPatchInfo>;
    if (typeof data.version !== 'string' || typeof data.build !== 'string') {
      return { status: 'error', reason: 'invalid' };
    }

    const remoteVersion = data.version.trim();
    const remoteBuild = data.build.trim();
    const verCmp = compareSemver(remoteVersion, CURRENT_APP_VERSION);
    const isNewer =
      verCmp > 0 || (verCmp === 0 && remoteBuild !== CURRENT_BUILD_ID);

    if (!isNewer) {
      return { status: 'up_to_date' };
    }

    const minVersion =
      typeof data.minVersion === 'string' && data.minVersion.trim().length > 0
        ? data.minVersion.trim()
        : undefined;
    const belowMin =
      minVersion !== undefined && compareSemver(CURRENT_APP_VERSION, minVersion) < 0;
    const forceFlag = Boolean(data.forceUpdate);
    const isForced = ALWAYS_FORCE_UPDATE || forceFlag || belowMin;

    return {
      status: 'update',
      patch: {
        version: remoteVersion,
        build: remoteBuild,
        minVersion,
        forceUpdate: forceFlag || ALWAYS_FORCE_UPDATE,
        isForced,
        forceReason: typeof data.forceReason === 'string' ? data.forceReason : undefined,
        notes: typeof data.notes === 'string' ? data.notes : undefined
      }
    };
  } catch {
    return { status: 'error', reason: 'network' };
  } finally {
    window.clearTimeout(timer);
  }
}

export async function checkForOtaPatch(timeoutMs = 5000): Promise<OtaPatchInfo | null> {
  const result = await checkForOtaPatchDetailed(timeoutMs);
  return result.status === 'update' ? result.patch : null;
}

export async function applyOtaPatch(): Promise<boolean> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return false;
  }

  try {
    if ('caches' in window) {
      const keys = await window.caches.keys();
      await Promise.all(keys.map((k) => window.caches.delete(k)));
    }
  } catch {
    // ignore cache clear errors on restricted WebViews
  }

  try {
    if ('serviceWorker' in navigator && typeof navigator.serviceWorker.getRegistrations === 'function') {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.unregister()));
    }
  } catch {
    // ignore service worker unregister errors
  }

  try {
    const url = new URL(window.location.href);
    url.searchParams.set('_ota', String(Date.now()));
    window.location.replace(url.toString());
    return true;
  } catch {
    window.location.reload();
    return true;
  }
}
