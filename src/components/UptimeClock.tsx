import { useEffect, useState } from 'react';

interface UptimeClockProps {
  active: boolean;
  startedAt: number | null;
  className?: string;
}

function formatUptime(startedAt: number | null, now: number): string {
  if (!startedAt) return '00:00:00';
  const totalSec = Math.max(0, Math.floor((now - startedAt) / 1000));
  const h = Math.floor(totalSec / 3600).toString().padStart(2, '0');
  const m = Math.floor((totalSec % 3600) / 60).toString().padStart(2, '0');
  const s = (totalSec % 60).toString().padStart(2, '0');
  return `${h}:${m}:${s}`;
}

export function UptimeClock({ active, startedAt, className }: UptimeClockProps) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!active || !startedAt) return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [active, startedAt]);

  return (
    <div
      className={
        className ??
        `mt-1 text-[23px] font-semibold leading-snug tracking-tight text-[var(--v-fg)] ${
          active ? 'font-mono tabular-nums' : ''
        }`
      }
    >
      {active ? formatUptime(startedAt, now) : 'พร้อมใช้งาน'}
    </div>
  );
}
