import {
  Activity,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  BatteryCharging,
  Bell,
  BellOff,
  CheckCircle2,
  Gauge,
  Power,
  Radar,
  Radio,
  RotateCcw,
  Shield
} from 'lucide-react';
import { LatencySparkline } from './LatencySparkline';
import { UptimeClock } from './UptimeClock';
import type { ProbeResult, RouterSnapshot } from '../types/router';

function formatRate(bytesPerSec: number): string {
  if (!Number.isFinite(bytesPerSec) || bytesPerSec <= 0) return '0 B/s';
  if (bytesPerSec >= 1_048_576) return `${(bytesPerSec / 1_048_576).toFixed(2)} MB/s`;
  if (bytesPerSec >= 1024) return `${(bytesPerSec / 1024).toFixed(1)} KB/s`;
  return `${Math.round(bytesPerSec)} B/s`;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
  if (bytes >= 1_073_741_824) return `${(bytes / 1_073_741_824).toFixed(2)} GB`;
  return `${(bytes / 1_048_576).toFixed(1)} MB`;
}

function SignalBars({ level }: { level: number }) {
  const heights = [6, 9, 12, 15];
  return (
    <div role="img" className="inline-flex items-end gap-[2.5px]" aria-label={`ความแรงสัญญาณ ${level} จาก 4 ขีด`}>
      {heights.map((h, idx) => {
        const filled = idx < level;
        const barColor =
          level >= 3 ? 'bg-[var(--v-green)]' : level === 2 ? 'bg-[var(--v-amber)]' : 'bg-[var(--v-red)]';
        return (
          <span
            key={h}
            style={{ height: `${h}px` }}
            className={`w-[3px] rounded-full transition-colors ${
              filled ? barColor : 'bg-[var(--v-border-strong)]'
            }`}
          />
        );
      })}
    </div>
  );
}

export interface OverviewViewProps {
  snapshot: RouterSnapshot | null;
  active: boolean;
  isToggling: boolean;
  rxRate: number;
  txRate: number;
  totalRate: number;
  rxPct: number;
  sessionTotalBytes: number;
  dataCapMb: number;
  capProgressPct: number;
  diag: RouterSnapshot['bandDiagnosis'] | undefined;
  probe: ProbeResult;
  probeBadge: { text: string; dot: string; textCls: string };
  pingHistory: Array<number | null>;
  alertEnabled: boolean;
  ap24: number;
  ap5: number;
  apTotal: number;
  securityScore: number;
  isCheckingUpdate: boolean;
  onToggleKeepAlive: () => void;
  onCycleCap: () => void;
  onResetSession: () => void;
  onToggleAlert: () => void;
  onQuickJump: (nav: 'clients' | 'tools', sub: 'nearby' | 'speed' | 'security' | 'band') => void;
  onCheckUpdate: () => void;
  onOpenNightClock: () => void;
}

export function OverviewView({
  snapshot,
  active,
  isToggling,
  rxRate,
  txRate,
  totalRate,
  rxPct,
  sessionTotalBytes,
  dataCapMb,
  capProgressPct,
  diag,
  probe,
  probeBadge,
  pingHistory,
  alertEnabled,
  ap24,
  ap5,
  apTotal,
  securityScore,
  isCheckingUpdate,
  onToggleKeepAlive,
  onCycleCap,
  onResetSession,
  onToggleAlert,
  onQuickJump,
  onCheckUpdate,
  onOpenNightClock
}: OverviewViewProps) {
  return (
        <main className="geist-view-enter flex flex-col gap-2.5">
          <div className="flex items-baseline justify-between px-1">
            <h2 className="text-[20px] font-bold leading-tight tracking-[-0.025em] text-[var(--v-fg)]">ภาพรวม</h2>
            <span className="font-mono text-[12px] text-[var(--v-muted)]">
              {snapshot?.networkType ?? 'กำลังเชื่อมต่อ'}
            </span>
          </div>

          {/* Hero Always-On Tile */}
          <section className="geist-card overflow-hidden rounded-2xl p-3.5">

            <div className="mb-2 flex items-center justify-between gap-2">
              <div>
                <div className="flex items-center gap-2 text-[12px] font-medium text-[var(--v-muted)]">
                  <span>โหมดเราเตอร์เปิดค้าง</span>
                  {snapshot?.batteryPercent !== null && snapshot?.batteryPercent !== undefined && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-[var(--v-border)] bg-[var(--v-surface-2)] px-2 py-0.5 font-mono text-[11px] tabular-nums text-[var(--v-fg)]">
                      <BatteryCharging className={`h-3 w-3 ${snapshot.isCharging ? 'text-[var(--v-green)]' : 'text-[var(--v-muted)]'}`} />
                      {snapshot.batteryPercent}%
                    </span>
                  )}
                </div>
                <UptimeClock active={active} startedAt={snapshot?.keepAliveStartedAt ?? null} />
              </div>

              <button
                type="button"
                onClick={onToggleKeepAlive}
                disabled={isToggling}
                className={`flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl px-4 text-[13px] font-semibold transition disabled:opacity-60 ${
                  active
                    ? 'border border-[var(--v-green)]/45 bg-[var(--v-green)]/12 text-[var(--v-green)]'
                    : 'geist-btn-primary'
                }`}
              >
                <Power className="h-4 w-4" />
                <span>{active ? 'ทำงานอยู่' : 'เปิดโหมด'}</span>
              </button>
            </div>

            <div className="overflow-hidden rounded-lg border border-[var(--v-border)] bg-[var(--v-surface-2)]">
              <div className="grid grid-cols-2 divide-x divide-[var(--v-border)]">
                <div className="flex items-center justify-between px-3 py-2">
                  <span className="flex items-center gap-1 text-[12px] text-[var(--v-muted)]">
                    <ArrowDown className="h-3.5 w-3.5 shrink-0 text-[var(--v-green)]" />
                    <span>ดาวน์โหลด</span>
                  </span>
                  <span className="font-mono text-[13px] font-semibold tabular-nums">{formatRate(rxRate)}</span>
                </div>
                <div className="flex items-center justify-between px-3 py-2">
                  <span className="flex items-center gap-1 text-[12px] text-[var(--v-muted)]">
                    <ArrowUp className="h-3.5 w-3.5 shrink-0 text-[var(--v-blue)]" />
                    <span>อัปโหลด</span>
                  </span>
                  <span className="font-mono text-[13px] font-semibold tabular-nums">{formatRate(txRate)}</span>
                </div>
              </div>

              <div className="flex h-[3px] w-full bg-[var(--v-border)]">
                <div
                  className="h-full bg-[var(--v-green)] transition-all duration-500"
                  style={{ width: `${totalRate > 0 ? rxPct : 0}%` }}
                />
                <div
                  className="h-full bg-[var(--v-blue)] transition-all duration-500"
                  style={{ width: `${totalRate > 0 ? 100 - rxPct : 0}%` }}
                />
              </div>

              <div className="flex items-center justify-between border-t border-[var(--v-border)] px-3 py-1.5 text-[12px]">
                <span className="text-[var(--v-muted)]">ใช้ไปรอบนี้</span>
                <span className="font-mono font-semibold tabular-nums text-[var(--v-fg)]">
                  {formatBytes(sessionTotalBytes)}
                </span>
              </div>
            </div>

            <div className="mt-2 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={onCycleCap}
                className="geist-btn-secondary inline-flex min-h-[44px] items-center rounded-lg px-3 text-[12px] font-medium"
              >
                {dataCapMb > 0 ? `โควต้า ${dataCapMb / 1024} GB (${capProgressPct}%)` : '+ ตั้งโควต้าเตือน'}
              </button>

              <button
                type="button"
                onClick={onResetSession}
                className="geist-btn-secondary inline-flex min-h-[44px] items-center gap-1.5 rounded-lg px-3 text-[12px] font-medium text-[var(--v-muted)]"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>รีเซ็ตยอด</span>
              </button>
            </div>

            {dataCapMb > 0 && (
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[var(--v-border)]">
                <div
                  className={`h-full transition-all ${
                    capProgressPct >= 90 ? 'bg-[var(--v-red)]' : capProgressPct >= 70 ? 'bg-[var(--v-amber)]' : 'bg-[var(--v-green)]'
                  }`}
                  style={{ width: `${capProgressPct}%` }}
                />
              </div>
            )}
          </section>

          {/* 2-Column Bento Telemetry Grid */}
          <div className="grid grid-cols-2 gap-2.5">
            {/* Bento Left: Cellular RF Tile */}
            <section className="geist-card flex flex-col justify-between rounded-xl p-3">
              <div className="flex items-center justify-between gap-1">
                <span className="flex items-center gap-1 text-[12px] font-medium text-[var(--v-muted)]">
                  <Radio className="h-3.5 w-3.5" />
                  <span>สัญญาณซิม</span>
                </span>
                <SignalBars level={snapshot?.level ?? 0} />
              </div>

              <div className="my-2">
                <div className="truncate font-mono text-[16px] font-semibold leading-snug text-[var(--v-fg)]">
                  {diag?.cellularBand?.split(' ')[0] ?? snapshot?.networkType ?? '—'}
                </div>
                <div className="mt-0.5 font-mono text-[12px] tabular-nums text-[var(--v-muted)]">
                  {snapshot?.dbm != null ? `${snapshot.dbm} dBm` : '-- dBm'} · SINR {diag?.sinrDb ?? '—'}
                </div>
              </div>

              <div className="truncate rounded-lg border border-[var(--v-border)] bg-[var(--v-surface-2)] px-2 py-1 font-mono text-[11px] text-[var(--v-fg)]">
                {snapshot?.dataSimLabel ?? snapshot?.carrierName ?? 'กำลังอ่านซิม'}
              </div>
            </section>

            {/* Bento Right: Watchdog Ping Tile */}
            <section className="geist-card flex flex-col justify-between rounded-xl p-3">
              <div className="flex items-center justify-between gap-1">
                <span className="flex items-center gap-1 text-[12px] font-medium text-[var(--v-muted)]">
                  <Activity className="h-3.5 w-3.5" />
                  <span>ความหน่วง</span>
                </span>
                <span className={`inline-flex items-center gap-1 text-[11px] font-semibold ${probeBadge.textCls}`}>
                  <span className={`h-1.5 w-1.5 rounded-full ${probeBadge.dot}`} />
                  {probeBadge.text}
                </span>
              </div>

              <div className="my-2 flex items-baseline gap-1">
                <span className="font-mono text-[26px] font-semibold leading-none tracking-tight tabular-nums">
                  {probe.latencyMs ?? '--'}
                </span>
                <span className="font-mono text-[12px] text-[var(--v-muted)]">ms</span>
              </div>

              <button
                type="button"
                onClick={onToggleAlert}
                className={`inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-lg border text-[12px] font-medium ${
                  alertEnabled
                    ? 'border-[var(--v-amber)]/40 bg-[var(--v-amber)]/10 text-[var(--v-amber)]'
                    : 'border-[var(--v-border)] bg-[var(--v-surface-2)] text-[var(--v-muted)]'
                }`}
              >
                {alertEnabled ? <Bell className="h-3.5 w-3.5" /> : <BellOff className="h-3.5 w-3.5" />}
                <span>{alertEnabled ? 'เปิดเสียงเตือน' : 'ปิดเสียงเตือน'}</span>
              </button>
            </section>
          </div>

          {/* Smart Signal & Wi-Fi Spectrum Card */}
          <section className="geist-card rounded-xl p-3">
            <button
              type="button"
              onClick={() => onQuickJump('tools', 'band')}
              className="mb-2 flex min-h-[44px] w-full items-center justify-between rounded-lg border border-[var(--v-border)] bg-[var(--v-surface-2)] px-3 text-left text-[12px] font-medium text-[var(--v-fg)]"
            >
              <span>โหมดปรับแต่งย่านสัญญาณ</span>
              <span className="font-mono text-[11px] text-[var(--v-muted)]">ปรับแต่ง →</span>
            </button>
            <div className="flex items-start gap-2.5 rounded-lg border border-[var(--v-border)] bg-[var(--v-surface-2)] px-3 py-2.5 text-[13px]">
              {diag?.isSlowRisk ? (
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--v-amber)]" />
              ) : (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[var(--v-green)]" />
              )}
              <div className="min-w-0">
                <div className="font-medium leading-snug text-[var(--v-fg)]">{diag?.verdict ?? 'กำลังวิเคราะห์ย่านสัญญาณ...'}</div>
                {diag?.recommendation && (
                  <div className="mt-0.5 text-[12px] leading-snug text-[var(--v-muted)]">{diag.recommendation}</div>
                )}
              </div>
            </div>

            <div className="mt-2.5 flex items-center justify-between text-[12px] text-[var(--v-muted)]">
              <span>Wi-Fi รอบข้าง</span>
              <span className="font-mono text-[11px] tabular-nums">
                2.4G: <strong className="text-[var(--v-fg)]">{ap24}</strong> · 5G:{' '}
                <strong className="text-[var(--v-fg)]">{ap5}</strong> จุด
              </span>
            </div>
            {ap24 + ap5 > 0 && (
              <div className="mt-1.5 flex h-1.5 w-full overflow-hidden rounded-full bg-[var(--v-border)]">
                <div
                  className="h-full bg-[var(--v-amber)] transition-all duration-500"
                  style={{ width: `${Math.round((ap24 / apTotal) * 100)}%` }}
                />
                <div
                  className="h-full bg-[var(--v-blue)] transition-all duration-500"
                  style={{ width: `${Math.round((ap5 / apTotal) * 100)}%` }}
                />
              </div>
            )}
          </section>

          {/* Live Latency Area Chart */}
          <section className="geist-card rounded-xl p-3">
            <div className="mb-2 flex items-center justify-between text-[12px] text-[var(--v-muted)]">
              <span className="font-medium text-[var(--v-fg)]">แนวโน้มความหน่วงอินเทอร์เน็ต</span>
              <span className="font-mono text-[11px]">{snapshot?.networkType ?? '—'}</span>
            </div>
            <LatencySparkline values={pingHistory} />
          </section>

          {/* Quick Jump Strip */}
          <div className="ios-section-label">ทางลัดด่วน</div>
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => onQuickJump('tools', 'speed')}
              className="geist-btn-secondary flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl px-2 text-[12px] font-medium"
            >
              <Gauge className="h-3.5 w-3.5 text-[var(--v-blue)]" />
              <span>วัดสปีด</span>
            </button>
            <button
              type="button"
              onClick={() => onQuickJump('clients', 'nearby')}
              className="geist-btn-secondary flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl px-2 text-[12px] font-medium"
            >
              <Radar className="h-3.5 w-3.5 text-[var(--v-green)]" />
              <span>สแกน Wi-Fi</span>
            </button>
            <button
              type="button"
              onClick={() => onQuickJump('tools', 'security')}
              className="geist-btn-secondary flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl px-2 text-[12px] font-medium"
            >
              <Shield className="h-3.5 w-3.5 text-[var(--v-fg)]" />
              <span>ปลอดภัย {securityScore}</span>
            </button>
          </div>

          {/* Compact Footer Info */}
          <div className="flex items-center justify-center gap-2 pt-0.5 text-[12px] text-[var(--v-muted)]">
            <span>
              อัปเดตล่าสุด{' '}
              <span className="font-mono tabular-nums">
                {new Date(snapshot?.timestamp ?? probe.checkedAt).toLocaleTimeString('th-TH', {
                  hour: '2-digit',
                  minute: '2-digit',
                  second: '2-digit'
                })}
              </span>
            </span>
            <button
              type="button"
              onClick={onCheckUpdate}
              disabled={isCheckingUpdate}
              className="min-h-[44px] px-1.5 font-medium text-[var(--v-fg)] underline-offset-4 hover:underline disabled:opacity-50"
            >
              {isCheckingUpdate ? '• กำลังเช็กแพตช์...' : '• เช็กอัปเดต'}
            </button>
            <button
              type="button"
              onClick={onOpenNightClock}
              className="min-h-[44px] px-1.5 font-medium text-[var(--v-fg)] underline-offset-4 hover:underline"
            >
              • โหมดกลางคืน
            </button>
          </div>
        </main>
  );
}
