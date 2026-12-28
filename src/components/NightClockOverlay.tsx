import { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, BatteryCharging, X } from 'lucide-react';
import { UptimeClock } from './UptimeClock';
import type { ProbeResult, RouterSnapshot } from '../types/router';

interface NightClockOverlayProps {
  open: boolean;
  onClose: () => void;
  active: boolean;
  snapshot: RouterSnapshot | null;
  probe: ProbeResult;
  rxRate: number;
  txRate: number;
}

function fmtRate(bytesPerSec: number): string {
  if (!Number.isFinite(bytesPerSec) || bytesPerSec <= 0) return '0 B/s';
  if (bytesPerSec >= 1_048_576) return `${(bytesPerSec / 1_048_576).toFixed(2)} MB/s`;
  if (bytesPerSec >= 1024) return `${(bytesPerSec / 1024).toFixed(1)} KB/s`;
  return `${Math.round(bytesPerSec)} B/s`;
}

export function NightClockOverlay({
  open,
  onClose,
  active,
  snapshot,
  probe,
  rxRate,
  txRate
}: NightClockOverlayProps) {
  const [now, setNow] = useState(() => new Date());
  const [shift, setShift] = useState({ x: 0, y: 0 });

  useEffect(() => {
    if (!open) return;
    // Sync immediately on open so stale mount timestamp never flashes
    setNow(new Date());
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') setNow(new Date());
    };
    window.addEventListener('keydown', onKey);
    document.addEventListener('visibilitychange', onVisible);
    const clockId = window.setInterval(() => setNow(new Date()), 1_000);
    // Subtle pixel shift every 60s to prevent OLED burn-in on always-on routers
    const shiftId = window.setInterval(() => {
      setShift({
        x: Math.round((Math.random() - 0.5) * 14),
        y: Math.round((Math.random() - 0.5) * 18)
      });
    }, 60_000);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('visibilitychange', onVisible);
      window.clearInterval(clockId);
      window.clearInterval(shiftId);
    };
  }, [open, onClose]);

  if (!open) return null;

  const timeStr = now.toLocaleTimeString('th-TH', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  });
  const dateStr = now.toLocaleDateString('th-TH', {
    weekday: 'short',
    day: 'numeric',
    month: 'short'
  });

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="โหมดนาฬิกากลางคืน"
      onClick={onClose}
      className="fixed inset-0 z-50 flex h-[100dvh] w-full flex-col items-center justify-center bg-black px-6 text-white select-none"
    >
      <div
        style={{ transform: `translate(${shift.x}px, ${shift.y}px)` }}
        className="flex w-full flex-col items-center gap-6 transition-transform duration-1000"
      >
        <div className="text-center">
          <div className="font-mono text-[68px] font-semibold leading-none tracking-[-0.04em] tabular-nums text-white/90">
            {timeStr}
          </div>
          <div className="mt-2 font-mono text-[13px] text-white/50">
            {dateStr} · {snapshot?.networkType ?? '—'}
          </div>
        </div>

        <div className="grid w-full grid-cols-3 gap-2.5 text-center">
          <div className="flex flex-col items-center justify-center rounded-xl border border-white/10 bg-white/[0.03] px-2 py-3">
            <div className="text-[11px] text-white/45">แบตเตอรี่</div>
            <div className="mt-1 inline-flex items-center gap-1 font-mono text-[15px] font-semibold leading-tight tabular-nums text-white/85">
              <BatteryCharging className="h-3.5 w-3.5 shrink-0 text-[var(--v-green)]" />
              {snapshot?.batteryPercent ?? '--'}%
            </div>
          </div>
          <div className="flex flex-col items-center justify-center rounded-xl border border-white/10 bg-white/[0.03] px-2 py-3">
            <div className="text-[11px] text-white/45">ความหน่วง</div>
            <div className="mt-1 font-mono text-[15px] font-semibold leading-tight tabular-nums text-white/85">
              {probe.latencyMs ?? '--'}
              <span className="ml-0.5 text-[11px] font-normal text-white/45">ms</span>
            </div>
          </div>
          <div className="flex flex-col items-center justify-center rounded-xl border border-white/10 bg-white/[0.03] px-2 py-3">
            <div className="text-[11px] text-white/45">Uptime</div>
            <UptimeClock
              active={active}
              startedAt={snapshot?.keepAliveStartedAt ?? null}
              className="mt-1 font-mono text-[15px] font-semibold leading-tight tabular-nums text-white/85"
            />
          </div>
        </div>

        <div className="flex w-full items-center justify-center gap-5 font-mono text-[12px] text-white/60 tabular-nums">
          <span className="inline-flex items-center gap-1">
            <ArrowDown className="h-3.5 w-3.5 text-[var(--v-green)]" />
            {fmtRate(rxRate)}
          </span>
          <span className="inline-flex items-center gap-1">
            <ArrowUp className="h-3.5 w-3.5 text-[var(--v-blue)]" />
            {fmtRate(txRate)}
          </span>
        </div>
      </div>

      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onClose();
        }}
        className="fixed bottom-[max(24px,env(safe-area-inset-bottom))] inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.06] px-4 text-[12px] font-medium text-white/70"
      >
        <X className="h-3.5 w-3.5" />
        <span>แตะเพื่อออกจากโหมดกลางคืน</span>
      </button>
    </div>
  );
}
