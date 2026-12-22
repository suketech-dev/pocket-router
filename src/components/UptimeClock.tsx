import { useEffect, useState } from 'react';

interface UptimeClockProps {
  active: boolean;
  startedAt: number | null;
}

function formatUptime(startedAt: number | null, now: number): string {
  if (!startedAt) return '00:00:00';
  const totalSec = Math.max(0, Math.floor((now - startedAt) / 1000));
  const h = Math.floor(totalSec / 3600).toString().padStart(2, '0');
  const m = Math.floor((totalSec % 3600) / 60).toString().padStart(2, '0');
  const s = (totalSec % 60).toString().padStart(2, '0');
  return `${h}:${m}:${s}`;
}

/**
 * Isolated 1-second uptime ticker so the rest of the dashboard never re-renders
 * every second (and runs zero intervals when Standby).
 */
export function UptimeClock({ active, startedAt }: UptimeClockProps) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!active || !startedAt) return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [active, startedAt]);

  return (
    <div className="mt-0.5 text-[22px] font-semibold tracking-tight tabular-nums">
      {active ? formatUptime(startedAt, now) : 'Standby'}
    </div>
  );
}
