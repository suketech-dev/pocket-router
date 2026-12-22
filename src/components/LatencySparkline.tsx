interface LatencySparklineProps {
  values: Array<number | null>;
}

export function LatencySparkline({ values }: LatencySparklineProps) {
  const valid = values.filter((v): v is number => v !== null);
  if (valid.length < 2) {
    return (
      <div className="flex h-10 items-center justify-center rounded-md border border-[var(--v-border)] bg-[var(--v-surface-2)] font-mono text-[11px] text-[var(--v-muted)]">
        Collecting ping samples...
      </div>
    );
  }

  const width = 280;
  const height = 36;
  const padY = 4;
  const maxVal = Math.max(100, ...valid);

  const points = values.map((val, idx) => {
    const x = values.length === 1 ? width / 2 : (idx / (values.length - 1)) * width;
    const clamped = val === null ? maxVal : val;
    const ratio = clamped / (maxVal || 1);
    const y = height - padY - ratio * (height - padY * 2);
    return { x, y, failed: val === null };
  });

  const path = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(' ');

  const latest = valid[valid.length - 1];
  const color = latest >= 250 ? '#f5a623' : latest >= 120 ? '#0070f3' : '#10b981';

  return (
    <div className="rounded-md border border-[var(--v-border)] bg-[var(--v-surface-2)] px-2.5 py-2">
      <svg viewBox={`0 0 ${width} ${height}`} className="h-8 w-full overflow-visible" aria-label="Ping sparkline">
        <line x1="0" y1={height / 2} x2={width} y2={height / 2} stroke="var(--v-border-strong)" strokeWidth="0.75" strokeDasharray="3 3" />
        <path d={path} fill="none" stroke={color} strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
        {points.map((p, i) => (p.failed ? <circle key={i} cx={p.x} cy={p.y} r="2.5" fill="#ff453a" /> : null))}
        <circle cx={points[points.length - 1].x} cy={points[points.length - 1].y} r="2.75" fill={color} />
      </svg>
    </div>
  );
}
