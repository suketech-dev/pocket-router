interface LatencySparklineProps {
  values: Array<number | null>;
}

export function LatencySparkline({ values }: LatencySparklineProps) {
  const valid = values.filter((v): v is number => v !== null);
  if (valid.length < 2) {
    return (
      <div className="flex h-9 items-center justify-center rounded-xl bg-black/[0.03] text-[11px] text-[var(--hig-secondary)] dark:bg-white/[0.05]">
        กำลังเก็บค่า Ping เพื่อแสดงแนวโน้ม...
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
  const color = latest >= 250 ? '#FF9500' : latest >= 120 ? '#007AFF' : '#34C759';

  return (
    <div className="rounded-xl bg-black/[0.03] px-2.5 py-1.5 dark:bg-white/[0.05]">
      <svg viewBox={`0 0 ${width} ${height}`} className="h-8 w-full overflow-visible" aria-label="Ping sparkline">
        <path d={path} fill="none" stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        {points.map((p, i) => (p.failed ? <circle key={i} cx={p.x} cy={p.y} r="2.5" fill="#FF3B30" /> : null))}
        <circle cx={points[points.length - 1].x} cy={points[points.length - 1].y} r="3" fill={color} />
      </svg>
    </div>
  );
}
