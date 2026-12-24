export type SpeedTestPresetMb = 2 | 10 | 25;

export type SpeedTestPhase = 'idle' | 'ping' | 'download' | 'upload' | 'done';

export interface SpeedTestProgress {
  phase: SpeedTestPhase;
  stageLabel: string;
  percent: number;
  liveMbps: number | null;
  livePingMs: number | null;
  samples: number[];
  edgeColo?: string;
}

export interface SpeedTestRecord {
  id: string;
  testedAt: number;
  downloadMbps: number | null;
  peakDownloadMbps?: number | null;
  uploadMbps?: number | null;
  avgPingMs: number | null;
  minPingMs?: number | null;
  jitterMs: number | null;
  packetLossPct: number;
  presetMb?: SpeedTestPresetMb;
  edgeColo?: string;
  networkLabel: string;
  error?: string;
}

export interface ConnectionQualitySummary {
  grade: 'ยอดเยี่ยม' | 'ดีมาก' | 'พอใช้' | 'ช้า';
  tone: 'green' | 'blue' | 'amber' | 'red';
  stream4k: 'ready' | 'fair' | 'poor';
  videoCall: 'ready' | 'fair' | 'poor';
  gaming: 'ready' | 'fair' | 'poor';
}

const HISTORY_KEY = 'pocket_router_speed_history_v1';
const MAX_RECORDS = 10;

const UPLOAD_PLAN_BYTES: Record<SpeedTestPresetMb, number[]> = {
  2: [256_000, 512_000],
  10: [512_000, 1_000_000, 1_000_000],
  25: [1_000_000, 2_000_000, 2_000_000]
};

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

export function evaluateConnectionQuality(record: SpeedTestRecord): ConnectionQualitySummary {
  const dl = record.downloadMbps ?? 0;
  const ul = record.uploadMbps ?? 0;
  const ping = record.avgPingMs ?? 999;
  const jitter = record.jitterMs ?? 999;
  const loss = record.packetLossPct;

  let grade: ConnectionQualitySummary['grade'] = 'ช้า';
  let tone: ConnectionQualitySummary['tone'] = 'red';
  if (dl >= 50 && ping <= 45 && loss === 0) {
    grade = 'ยอดเยี่ยม';
    tone = 'green';
  } else if (dl >= 20 && ping <= 75 && loss <= 5) {
    grade = 'ดีมาก';
    tone = 'blue';
  } else if (dl >= 8 && loss <= 10) {
    grade = 'พอใช้';
    tone = 'amber';
  }

  const stream4k: ConnectionQualitySummary['stream4k'] =
    dl >= 25 && loss <= 2 ? 'ready' : dl >= 10 && loss <= 5 ? 'fair' : 'poor';

  const hasUpload = record.uploadMbps != null;
  const videoCall: ConnectionQualitySummary['videoCall'] =
    dl >= 5 && (!hasUpload || ul >= 3) && ping <= 80 && jitter <= 30 && loss <= 2
      ? 'ready'
      : dl >= 2 && ping <= 150 && loss <= 5
        ? 'fair'
        : 'poor';

  const gaming: ConnectionQualitySummary['gaming'] =
    ping <= 45 && jitter <= 15 && loss === 0
      ? 'ready'
      : ping <= 85 && jitter <= 30 && loss <= 2
        ? 'fair'
        : 'poor';

  return { grade, tone, stream4k, videoCall, gaming };
}

function createAbortError(): Error {
  const err = new Error('Aborted');
  err.name = 'AbortError';
  return err;
}

function linkAbortSignal(parent?: AbortSignal, timeoutMs?: number): {
  signal: AbortSignal;
  cleanup: () => void;
} {
  const controller = new AbortController();
  const onParentAbort = () => controller.abort();
  if (parent) {
    if (parent.aborted) {
      controller.abort();
    } else {
      parent.addEventListener('abort', onParentAbort, { once: true });
    }
  }
  const timer =
    typeof timeoutMs === 'number'
      ? window.setTimeout(() => controller.abort(), timeoutMs)
      : null;

  return {
    signal: controller.signal,
    cleanup: () => {
      if (timer !== null) window.clearTimeout(timer);
      if (parent) parent.removeEventListener('abort', onParentAbort);
    }
  };
}

async function singleEdgePing(
  parentSignal?: AbortSignal,
  timeoutMs = 2500
): Promise<{ ms: number | null; colo?: string }> {
  const { signal, cleanup } = linkAbortSignal(parentSignal, timeoutMs);
  const start = performance.now();
  try {
    const res = await fetch(
      `https://speed.cloudflare.com/__down?bytes=0&t=${Date.now()}-${Math.random()}`,
      {
        method: 'GET',
        cache: 'no-store',
        signal
      }
    );
    const ms = Math.max(1, Math.round(performance.now() - start));
    const colo = res.headers.get('cf-meta-colo') ?? undefined;
    return { ms: res.ok ? ms : null, colo };
  } catch {
    if (parentSignal?.aborted) throw createAbortError();
    return { ms: null };
  } finally {
    cleanup();
  }
}

async function measureDownloadStream(
  bytes: number,
  onSample: (mbps: number, progressRatio: number, colo?: string) => void,
  parentSignal?: AbortSignal,
  timeoutMs = 18_000
): Promise<{ mbps: number | null; peakMbps: number | null; colo?: string; error?: string }> {
  const { signal, cleanup } = linkAbortSignal(parentSignal, timeoutMs);
  const start = performance.now();
  try {
    const res = await fetch(`https://speed.cloudflare.com/__down?bytes=${bytes}&t=${Date.now()}`, {
      method: 'GET',
      cache: 'no-store',
      signal
    });
    if (!res.ok) {
      return {
        mbps: null,
        peakMbps: null,
        error: `เซิร์ฟเวอร์ทดสอบตอบกลับ HTTP ${res.status}`
      };
    }

    const colo = res.headers.get('cf-meta-colo') ?? undefined;
    const totalExpected = Number(res.headers.get('content-length')) || bytes;
    let received = 0;
    let peakMbps = 0;

    if (res.body && typeof res.body.getReader === 'function') {
      const reader = res.body.getReader();
      let lastReportAt = start;
      let lastReportBytes = 0;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          received += value.byteLength;
          const now = performance.now();
          const windowMs = now - lastReportAt;
          if (windowMs >= 110) {
            const deltaBytes = received - lastReportBytes;
            const instMbps = Number(((deltaBytes * 8) / (windowMs / 1000) / 1_000_000).toFixed(1));
            if (instMbps > peakMbps) peakMbps = instMbps;
            onSample(instMbps, Math.min(1, received / totalExpected), colo);
            lastReportAt = now;
            lastReportBytes = received;
          }
        }
      }
    } else {
      const buf = await res.arrayBuffer();
      received = buf.byteLength;
    }

    const elapsedSec = Math.max(0.05, (performance.now() - start) / 1000);
    const avgMbps = Number(((received * 8) / elapsedSec / 1_000_000).toFixed(1));
    const finalPeak = Number(Math.max(avgMbps, peakMbps).toFixed(1));
    onSample(avgMbps, 1, colo);
    return { mbps: avgMbps, peakMbps: finalPeak, colo };
  } catch (err) {
    if (parentSignal?.aborted) throw createAbortError();
    const msg =
      err instanceof Error && err.name === 'AbortError'
        ? 'หมดเวลาวัดดาวน์โหลด Cloudflare'
        : 'ไม่สามารถเชื่อมต่อ Cloudflare Speed Test';
    return { mbps: null, peakMbps: null, error: msg };
  } finally {
    cleanup();
  }
}

async function measureUploadMultiChunk(
  chunkSizes: number[],
  onSample: (mbps: number, progressRatio: number) => void,
  parentSignal?: AbortSignal,
  timeoutMs = 18_000
): Promise<{ mbps: number | null; error?: string }> {
  const { signal, cleanup } = linkAbortSignal(parentSignal, timeoutMs);
  const totalBytes = chunkSizes.reduce((acc, n) => acc + n, 0);
  let sentBytes = 0;
  let totalElapsedMs = 0;

  try {
    for (let i = 0; i < chunkSizes.length; i++) {
      if (parentSignal?.aborted) throw createAbortError();
      const size = chunkSizes[i];
      const payload = new Uint8Array(size);
      // Fill lightweight deterministic pattern so transfer isn't trivially zero-compressed
      for (let j = 0; j < size; j += 257) {
        payload[j] = (j * 31 + i) & 0xff;
      }

      const t0 = performance.now();
      const res = await fetch(`https://speed.cloudflare.com/__up?t=${Date.now()}-${i}`, {
        method: 'POST',
        body: payload,
        headers: { 'Content-Type': 'application/octet-stream' },
        cache: 'no-store',
        signal
      });
      const dtMs = Math.max(20, performance.now() - t0);
      if (!res.ok) {
        return { mbps: null, error: `อัปโหลดไม่สำเร็จ (HTTP ${res.status})` };
      }

      sentBytes += size;
      totalElapsedMs += dtMs;
      const chunkMbps = Number(((size * 8) / (dtMs / 1000) / 1_000_000).toFixed(1));
      onSample(chunkMbps, Math.min(1, sentBytes / totalBytes));
    }

    const avgMbps = Number(
      ((sentBytes * 8) / Math.max(0.05, totalElapsedMs / 1000) / 1_000_000).toFixed(1)
    );
    return { mbps: avgMbps };
  } catch (err) {
    if (parentSignal?.aborted) throw createAbortError();
    const msg =
      err instanceof Error && err.name === 'AbortError'
        ? 'หมดเวลาวัดอัปโหลด Cloudflare'
        : 'วัดอัปโหลดไม่สำเร็จ';
    return { mbps: null, error: msg };
  } finally {
    cleanup();
  }
}

export async function runProSpeedTest(
  networkLabel: string,
  presetMb: SpeedTestPresetMb = 10,
  onProgress?: (progress: SpeedTestProgress) => void,
  signal?: AbortSignal
): Promise<SpeedTestRecord> {
  const samples: number[] = [];
  let edgeColo: string | undefined;

  // Phase 1: Warmup + 5 steady-state ping samples (0% -> 20%)
  onProgress?.({
    phase: 'ping',
    stageLabel: 'วัด Ping & ความนิ่ง (5 ครั้ง)...',
    percent: 4,
    liveMbps: null,
    livePingMs: null,
    samples: []
  });

  // 1 warmup ping to establish TLS/HTTP2 connection (not counted in jitter)
  const warmup = await singleEdgePing(signal);
  if (warmup.colo) edgeColo = warmup.colo;

  const pings: number[] = [];
  let lost = 0;
  for (let i = 0; i < 5; i++) {
    if (signal?.aborted) throw createAbortError();
    const res = await singleEdgePing(signal);
    if (res.colo && !edgeColo) edgeColo = res.colo;
    if (res.ms === null) {
      lost += 1;
    } else {
      pings.push(res.ms);
    }
    onProgress?.({
      phase: 'ping',
      stageLabel: `วัด Ping & ความนิ่ง (${i + 1}/5)...`,
      percent: Math.round(6 + ((i + 1) / 5) * 14),
      liveMbps: null,
      livePingMs: res.ms,
      samples: [],
      edgeColo
    });
  }

  const avgPingMs =
    pings.length > 0 ? Math.round(pings.reduce((a, b) => a + b, 0) / pings.length) : null;
  const minPingMs = pings.length > 0 ? Math.min(...pings) : null;

  let jitterMs: number | null = null;
  if (pings.length >= 2) {
    let diffSum = 0;
    for (let i = 1; i < pings.length; i++) {
      diffSum += Math.abs(pings[i] - pings[i - 1]);
    }
    jitterMs = Math.round(diffSum / (pings.length - 1));
  }
  const packetLossPct = Math.round((lost / 5) * 100);

  // Phase 2: Streaming Download (20% -> 65%)
  const downloadBytes = presetMb * 1_000_000;
  onProgress?.({
    phase: 'download',
    stageLabel: `กำลังวัดดาวน์โหลด (${presetMb} MB)...`,
    percent: 22,
    liveMbps: 0,
    livePingMs: avgPingMs,
    samples: [],
    edgeColo
  });

  const dl = await measureDownloadStream(
    downloadBytes,
    (mbps, ratio, colo) => {
      if (colo && !edgeColo) edgeColo = colo;
      samples.push(mbps);
      if (samples.length > 24) samples.shift();
      onProgress?.({
        phase: 'download',
        stageLabel: `กำลังวัดดาวน์โหลด (${presetMb} MB)...`,
        percent: Math.round(22 + ratio * 43),
        liveMbps: mbps,
        livePingMs: avgPingMs,
        samples: [...samples],
        edgeColo
      });
    },
    signal
  );

  // Phase 3: Multi-chunk Upload (65% -> 100%)
  const uploadSamples: number[] = [];
  const uploadPlan = UPLOAD_PLAN_BYTES[presetMb];
  const uploadMbLabel = (uploadPlan.reduce((a, b) => a + b, 0) / 1_000_000).toFixed(1).replace(/\.0$/, '');

  let ul: { mbps: number | null; error?: string } = { mbps: null };
  if (dl.mbps !== null) {
    onProgress?.({
      phase: 'upload',
      stageLabel: `กำลังวัดอัปโหลด (${uploadMbLabel} MB)...`,
      percent: 68,
      liveMbps: 0,
      livePingMs: avgPingMs,
      samples: [],
      edgeColo
    });

    ul = await measureUploadMultiChunk(
      uploadPlan,
      (mbps, ratio) => {
        uploadSamples.push(mbps);
        onProgress?.({
          phase: 'upload',
          stageLabel: `กำลังวัดอัปโหลด (${uploadMbLabel} MB)...`,
          percent: Math.round(68 + ratio * 30),
          liveMbps: mbps,
          livePingMs: avgPingMs,
          samples: [...uploadSamples],
          edgeColo
        });
      },
      signal
    );
  }

  onProgress?.({
    phase: 'done',
    stageLabel: 'วัดสปีดเสร็จสิ้น',
    percent: 100,
    liveMbps: dl.mbps,
    livePingMs: avgPingMs,
    samples: samples.length > 0 ? [...samples] : uploadSamples,
    edgeColo
  });

  return {
    id: `${Date.now()}`,
    testedAt: Date.now(),
    downloadMbps: dl.mbps,
    peakDownloadMbps: dl.peakMbps,
    uploadMbps: ul.mbps,
    avgPingMs,
    minPingMs,
    jitterMs,
    packetLossPct,
    presetMb,
    edgeColo,
    networkLabel,
    error: dl.error ?? ul.error
  };
}

export async function runQuickSpeedTest(
  networkLabel: string,
  onStage?: (stage: string) => void
): Promise<SpeedTestRecord> {
  return runProSpeedTest(networkLabel, 2, (p) => onStage?.(p.stageLabel));
}
