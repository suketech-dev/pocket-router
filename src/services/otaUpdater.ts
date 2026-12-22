export const CURRENT_APP_VERSION = 'v4.0.0';
export const CURRENT_BUILD_ID = '2026.12.22.3';

export interface OtaPatchInfo {
  version: string;
  build: string;
  notes?: string;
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
    return {
      version: data.version,
      build: data.build,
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
