export interface SpeedTestRecord {
  id: string;
  testedAt: number;
  downloadMbps: number | null;
  avgPingMs: number | null;
  jitterMs: number | null;
  packetLossPct: number;
  networkLabel: string;
  error?: string;
}

const HISTORY_KEY = 'pocket_router_speed_history_v1';
const MAX_RECORDS = 10;

export function loadSpeedHistory(): SpeedTestRecord[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SpeedTestRecord[]).slice(0, MAX_RECORDS) : [];
  } catch {
    return [];
  }
}

export function saveSpeedRecord(record: SpeedTestRecord): SpeedTestRecord[] {
  const next = [record, ...loadSpeedHistory()].slice(0, MAX_RECORDS);
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
  return next;
}

export function clearSpeedHistory(): void {
  try {
    localStorage.removeItem(HISTORY_KEY);
  } catch {
    // ignore
  }
}

async function singlePing(timeoutMs = 2500): Promise<number | null> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  const start = performance.now();
  try {
    await fetch(`https://www.google.com/generate_204?st=${Date.now()}-${Math.random()}`, {
      method: 'GET',
      mode: 'no-cors',
      cache: 'no-store',
      signal: controller.signal
    });
    return Math.max(1, Math.round(performance.now() - start));
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

async function measureDownloadMbps(
  bytes = 2_000_000,
  timeoutMs = 8000
): Promise<{ mbps: number | null; error?: string }> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  const start = performance.now();
  try {
    const res = await fetch(`https://speed.cloudflare.com/__down?bytes=${bytes}&t=${Date.now()}`, {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal
    });
    if (!res.ok) {
      return { mbps: null, error: `เซิร์ฟเวอร์ทดสอบตอบกลับ HTTP ${res.status}` };
    }
    const buf = await res.arrayBuffer();
    const elapsedSec = Math.max(0.05, (performance.now() - start) / 1000);
    const bits = buf.byteLength * 8;
    return { mbps: Number((bits / elapsedSec / 1_000_000).toFixed(1)) };
  } catch (err) {
    const msg = err instanceof Error && err.name === 'AbortError'
      ? 'หมดเวลาเชื่อมต่อ Cloudflare (8 วิ)'
      : 'ไม่สามารถเชื่อมต่อ Cloudflare Speed Test';
    return { mbps: null, error: msg };
  } finally {
    window.clearTimeout(timer);
  }
}

export async function runQuickSpeedTest(
  networkLabel: string,
  onStage?: (stage: string) => void
): Promise<SpeedTestRecord> {
  onStage?.('วัด Ping & Jitter (5 ครั้ง)...');
  const pings: number[] = [];
  let lost = 0;
  for (let i = 0; i < 5; i++) {
    const ms = await singlePing();
    if (ms === null) lost += 1;
    else pings.push(ms);
  }

  const avgPingMs =
    pings.length > 0 ? Math.round(pings.reduce((a, b) => a + b, 0) / pings.length) : null;

  let jitterMs: number | null = null;
  if (pings.length >= 2) {
    let diffSum = 0;
    for (let i = 1; i < pings.length; i++) {
      diffSum += Math.abs(pings[i] - pings[i - 1]);
    }
    jitterMs = Math.round(diffSum / (pings.length - 1));
  }

  const packetLossPct = Math.round((lost / 5) * 100);

  onStage?.('วัดความเร็ว Download (2 MB)...');
  const dl = await measureDownloadMbps(2_000_000);

  return {
    id: `${Date.now()}`,
    testedAt: Date.now(),
    downloadMbps: dl.mbps,
    avgPingMs,
    jitterMs,
    packetLossPct,
    networkLabel,
    error: dl.error
  };
}
