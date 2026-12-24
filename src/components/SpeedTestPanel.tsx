import { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Play, Square, Trash2 } from 'lucide-react';
import {
  clearSpeedHistory,
  evaluateConnectionQuality,
  loadSpeedHistory,
  runProSpeedTest,
  saveSpeedRecord,
  type SpeedTestPresetMb,
  type SpeedTestProgress,
  type SpeedTestRecord
} from '../services/speedTest';

interface SpeedTestPanelProps {
  networkLabel: string;
}

const PRESETS: Array<{ mb: SpeedTestPresetMb; label: string }> = [
  { mb: 2, label: '2 MB' },
  { mb: 10, label: '10 MB' },
  { mb: 25, label: '25 MB' }
];

function SpeedCurve({ samples, color }: { samples: number[]; color: string }) {
  if (samples.length < 2) {
    return (
      <div className="flex h-12 w-full items-center justify-center rounded-lg border border-dashed border-[var(--v-border)] text-[11px] text-[var(--v-muted)]">
        กราฟความเร็วแบบเรียลไทม์จะแสดงระหว่างทดสอบ
      </div>
    );
  }

  const maxVal = Math.max(10, ...samples);
  const w = 280;
  const h = 48;
  const padY = 4;
  const stepX = w / Math.max(1, samples.length - 1);

  const points = samples.map((val, idx) => {
    const x = idx * stepX;
    const y = h - padY - (Math.max(0, val) / maxVal) * (h - padY * 2);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });

  const polyline = points.join(' ');
  const area = `0,${h} ${polyline} ${w},${h}`;

  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      preserveAspectRatio="none"
      className="h-12 w-full overflow-visible"
      role="img"
      aria-label="กราฟความเร็วอินเทอร์เน็ตแบบเรียลไทม์"
    >
      <polygon points={area} fill={color} fillOpacity="0.14" />
      <polyline
        fill="none"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={polyline}
      />
    </svg>
  );
}

function readinessDot(level: 'ready' | 'fair' | 'poor'): string {
  if (level === 'ready') return 'bg-[var(--v-green)]';
  if (level === 'fair') return 'bg-[var(--v-amber)]';
  return 'bg-[var(--v-red)]';
}

function gradeBadgeClass(tone: 'green' | 'blue' | 'amber' | 'red'): string {
  if (tone === 'green') return 'border-[var(--v-green)]/35 bg-[var(--v-green)]/10 text-[var(--v-green)]';
  if (tone === 'blue') return 'border-[var(--v-blue)]/35 bg-[var(--v-blue)]/10 text-[var(--v-blue)]';
  if (tone === 'amber') return 'border-[var(--v-amber)]/35 bg-[var(--v-amber)]/10 text-[var(--v-amber)]';
  return 'border-[var(--v-red)]/35 bg-[var(--v-red)]/10 text-[var(--v-red)]';
}

export function SpeedTestPanel({ networkLabel }: SpeedTestPanelProps) {
  const [history, setHistory] = useState<SpeedTestRecord[]>(loadSpeedHistory);
  const [presetMb, setPresetMb] = useState<SpeedTestPresetMb>(10);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<SpeedTestProgress | null>(null);
  const [lastCurve, setLastCurve] = useState<number[]>([]);
  const [confirmClear, setConfirmClear] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const latest = history[0] ?? null;
  const quality = latest && latest.downloadMbps != null ? evaluateConnectionQuality(latest) : null;

  useEffect(() => {
    if (!confirmClear) return;
    const t = window.setTimeout(() => setConfirmClear(false), 3000);
    return () => window.clearTimeout(t);
  }, [confirmClear]);

  useEffect(() => () => {
    abortRef.current?.abort();
  }, []);

  const handleRun = async () => {
    if (running) {
      abortRef.current?.abort();
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setRunning(true);
    setProgress({
      phase: 'ping',
      stageLabel: 'กำลังเชื่อมต่อ Cloudflare Edge...',
      percent: 2,
      liveMbps: null,
      livePingMs: null,
      samples: []
    });

    try {
      const record = await runProSpeedTest(
        networkLabel,
        presetMb,
        (p) => {
          setProgress(p);
          if (p.samples.length >= 2) {
            setLastCurve(p.samples);
          }
        },
        controller.signal
      );
      setHistory(saveSpeedRecord(record));
    } catch (err) {
      if (!(err instanceof Error && err.name === 'AbortError')) {
        // Unexpected failure handled inside runProSpeedTest
      }
    } finally {
      abortRef.current = null;
      setRunning(false);
    }
  };

  const handleClear = () => {
    if (!confirmClear) {
      setConfirmClear(true);
      return;
    }
    setConfirmClear(false);
    clearSpeedHistory();
    setHistory([]);
    setLastCurve([]);
  };

  const activeColo = progress?.edgeColo ?? latest?.edgeColo;
  const heroValue = running
    ? progress?.phase === 'ping'
      ? progress.livePingMs != null
        ? `${progress.livePingMs}`
        : '--'
      : progress?.liveMbps != null
        ? `${progress.liveMbps}`
        : '--'
    : latest?.downloadMbps != null
      ? `${latest.downloadMbps}`
      : '--';

  const heroUnit = running && progress?.phase === 'ping' ? 'ms' : 'Mbps';
  const heroLabel = running
    ? progress?.phase === 'upload'
      ? 'ความเร็วอัปโหลดสด'
      : progress?.phase === 'ping'
        ? 'กำลังวัด Ping'
        : 'ความเร็วดาวน์โหลดสด'
    : 'ดาวน์โหลดล่าสุด';

  const curveColor = running && progress?.phase === 'upload' ? 'var(--v-blue)' : 'var(--v-green)';
  const curveSamples = running ? (progress?.samples ?? []) : lastCurve;

  return (
    <div className="space-y-3">
      {/* Top Meta Row + Payload Size Selector */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5 text-[12px] text-[var(--v-muted)]">
          <span className="truncate">
            ผ่าน <span className="font-mono font-medium text-[var(--v-fg)]">{networkLabel}</span>
          </span>
          {activeColo && (
            <span className="shrink-0 rounded border border-[var(--v-border)] bg-[var(--v-surface-2)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--v-muted)]">
              CF · {activeColo}
            </span>
          )}
        </div>

        <div
          role="group"
          aria-label="เลือกขนาดข้อมูลทดสอบ"
          className="grid grid-cols-3 rounded-lg border border-[var(--v-border)] bg-[var(--v-surface-2)] p-0.5"
        >
          {PRESETS.map((p) => {
            const selected = presetMb === p.mb;
            return (
              <button
                key={p.mb}
                type="button"
                disabled={running}
                onClick={() => setPresetMb(p.mb)}
                aria-pressed={selected}
                className={`min-h-[44px] rounded-md px-2.5 font-mono text-[11px] font-medium transition disabled:opacity-50 ${
                  selected
                    ? 'bg-[var(--v-fg)] text-[var(--v-bg)]'
                    : 'text-[var(--v-muted)] hover:text-[var(--v-fg)]'
                }`}
              >
                {p.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Hero Live Speed Readout + Real-Time Sparkline Card */}
      <div className="rounded-xl border border-[var(--v-border)] bg-[var(--v-surface-2)] p-3.5">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="text-[11px] font-medium text-[var(--v-muted)]">{heroLabel}</div>
            <div className="mt-0.5 flex items-baseline gap-1.5 font-mono">
              <span className="text-[32px] font-semibold leading-none tracking-[-0.03em] tabular-nums text-[var(--v-fg)]">
                {heroValue}
              </span>
              <span className="text-[13px] font-medium text-[var(--v-muted)]">{heroUnit}</span>
            </div>
          </div>

          {!running && quality && (
            <span
              className={`inline-flex items-center rounded-full border px-2.5 py-1 text-[11px] font-semibold ${gradeBadgeClass(
                quality.tone
              )}`}
            >
              {quality.grade}
            </span>
          )}

          {running && progress && (
            <span className="font-mono text-[12px] font-semibold tabular-nums text-[var(--v-blue)]">
              {progress.percent}%
            </span>
          )}
        </div>

        <div className="mt-3">
          <SpeedCurve samples={curveSamples} color={curveColor} />
        </div>

        {running && progress && (
          <div className="mt-2.5 space-y-1.5">
            <div className="h-1 w-full overflow-hidden rounded-full bg-[var(--v-border)]">
              <div
                className="h-full rounded-full bg-[var(--v-blue)] transition-all duration-200"
                style={{ width: `${progress.percent}%` }}
              />
            </div>
            <div className="text-center text-[11px] font-medium text-[var(--v-blue)]">
              {progress.stageLabel}
            </div>
          </div>
        )}

        <button
          type="button"
          onClick={() => void handleRun()}
          className={`mt-3 inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-lg px-4 text-[13px] font-semibold transition ${
            running
              ? 'border border-[var(--v-red)]/40 bg-[var(--v-red)]/10 text-[var(--v-red)]'
              : 'geist-btn-primary'
          }`}
        >
          {running ? (
            <>
              <Square className="h-3.5 w-3.5 fill-current" />
              <span>หยุดทดสอบ</span>
            </>
          ) : (
            <>
              <Play className="h-3.5 w-3.5 fill-current" />
              <span>เริ่มวัดสปีด ({presetMb} MB)</span>
            </>
          )}
        </button>
      </div>

      {latest?.error && !running && (
        <div
          role="alert"
          className="rounded-lg border border-[var(--v-amber)]/40 bg-[var(--v-amber)]/10 px-3 py-2 text-[12px] text-[var(--v-amber)]"
        >
          {latest.error}
        </div>
      )}

      {/* 2x2 Detailed Metrics Grid */}
      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-lg border border-[var(--v-border)] bg-[var(--v-surface-2)] px-3 py-2.5">
          <div className="flex items-center gap-1 text-[11px] text-[var(--v-muted)]">
            <ArrowDown className="h-3.5 w-3.5 text-[var(--v-green)]" />
            <span>ดาวน์โหลด</span>
          </div>
          <div className="mt-1 font-mono text-[16px] font-semibold tabular-nums text-[var(--v-fg)]">
            {latest?.downloadMbps != null ? latest.downloadMbps : '--'}
            <span className="ml-1 text-[11px] font-normal text-[var(--v-muted)]">Mbps</span>
          </div>
          {latest?.peakDownloadMbps != null && (
            <div className="mt-0.5 font-mono text-[11px] text-[var(--v-muted)]">
              สูงสุด {latest.peakDownloadMbps} Mbps
            </div>
          )}
        </div>

        <div className="rounded-lg border border-[var(--v-border)] bg-[var(--v-surface-2)] px-3 py-2.5">
          <div className="flex items-center gap-1 text-[11px] text-[var(--v-muted)]">
            <ArrowUp className="h-3.5 w-3.5 text-[var(--v-blue)]" />
            <span>อัปโหลด</span>
          </div>
          <div className="mt-1 font-mono text-[16px] font-semibold tabular-nums text-[var(--v-fg)]">
            {latest?.uploadMbps != null ? latest.uploadMbps : '--'}
            <span className="ml-1 text-[11px] font-normal text-[var(--v-muted)]">Mbps</span>
          </div>
          <div className="mt-0.5 font-mono text-[11px] text-[var(--v-muted)]">
            {latest?.presetMb ? `ชุดทดสอบ ${latest.presetMb} MB` : 'Cloudflare Edge'}
          </div>
        </div>

        <div className="rounded-lg border border-[var(--v-border)] bg-[var(--v-surface-2)] px-3 py-2.5">
          <div className="text-[11px] text-[var(--v-muted)]">ปิง / ความนิ่ง</div>
          <div className="mt-1 font-mono text-[16px] font-semibold tabular-nums text-[var(--v-fg)]">
            {latest?.avgPingMs != null ? latest.avgPingMs : '--'}
            <span className="ml-1 text-[11px] font-normal text-[var(--v-muted)]">ms</span>
          </div>
          <div className="mt-0.5 font-mono text-[11px] text-[var(--v-muted)]">
            Jitter {latest?.jitterMs != null ? `${latest.jitterMs} ms` : '--'}
          </div>
        </div>

        <div className="rounded-lg border border-[var(--v-border)] bg-[var(--v-surface-2)] px-3 py-2.5">
          <div className="text-[11px] text-[var(--v-muted)]">แพ็กเก็ตหล่น</div>
          <div className="mt-1 font-mono text-[16px] font-semibold tabular-nums text-[var(--v-fg)]">
            {latest ? `${latest.packetLossPct}%` : '--'}
          </div>
          <div className="mt-0.5 font-mono text-[11px] text-[var(--v-muted)]">
            {latest?.minPingMs != null ? `ต่ำสุด ${latest.minPingMs} ms` : '5 ตัวอย่าง'}
          </div>
        </div>
      </div>

      {/* Practical Usage Readiness Pills */}
      {quality && (
        <div className="grid grid-cols-3 gap-1.5">
          {[
            { label: 'วิดีโอ 4K', state: quality.stream4k },
            { label: 'ประชุม · Call', state: quality.videoCall },
            { label: 'เล่นเกม', state: quality.gaming }
          ].map((item) => (
            <div
              key={item.label}
              className="flex items-center justify-center gap-1.5 rounded-lg border border-[var(--v-border)] bg-[var(--v-surface)] px-2 py-2 text-[11px] font-medium text-[var(--v-fg)]"
            >
              <span className={`h-2 w-2 shrink-0 rounded-full ${readinessDot(item.state)}`} />
              <span className="truncate">{item.label}</span>
            </div>
          ))}
        </div>
      )}

      {/* Recent History (up to 5 records) */}
      {history.length > 0 && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[12px] text-[var(--v-muted)]">
            <span>ประวัติการวัดล่าสุด ({Math.min(history.length, 5)})</span>
            <button
              type="button"
              onClick={handleClear}
              className={`inline-flex min-h-[44px] items-center gap-1 rounded-lg px-2 text-[12px] font-medium ${
                confirmClear
                  ? 'border border-[var(--v-red)]/35 bg-[var(--v-red)]/10 text-[var(--v-red)]'
                  : 'text-[var(--v-red)]'
              }`}
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>{confirmClear ? 'แตะอีกครั้งเพื่อล้าง' : 'ล้าง'}</span>
            </button>
          </div>
          <div className="divide-y divide-[var(--v-border)] overflow-hidden rounded-lg border border-[var(--v-border)]">
            {history.slice(0, 5).map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-2 bg-[var(--v-surface)] px-3 py-2 font-mono text-[11px]"
              >
                <span className="truncate text-[var(--v-muted)]">
                  {new Date(item.testedAt).toLocaleTimeString('th-TH', {
                    hour: '2-digit',
                    minute: '2-digit'
                  })}{' '}
                  • {item.networkLabel}
                </span>
                <span className="shrink-0 font-semibold tabular-nums text-[var(--v-fg)]">
                  ↓{item.downloadMbps != null ? item.downloadMbps : '—'}
                  {item.uploadMbps != null ? ` ↑${item.uploadMbps}` : ''} Mbps ·{' '}
                  {item.avgPingMs != null ? `${item.avgPingMs}ms` : 'ผิดพลาด'}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
