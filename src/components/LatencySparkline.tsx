import { useId } from 'react';

interface LatencySparklineProps {
  values: Array<number | null>;
}

export function LatencySparkline({ values }: LatencySparklineProps) {
  const gradId = useId();
  const valid = values.filter((v): v is number => v !== null);

  if (valid.length < 2) {
    return (
      <div className="flex h-16 items-center justify-center rounded-lg border border-dashed border-[var(--v-border)] bg-[var(--v-surface-2)] text-[12px] text-[var(--v-muted)]">
        กำลังเก็บค่า Ping เพื่อแสดงแนวโน้ม...
      </div>
    );
  }

  const width = 280;
  const height = 52;
  const padTop = 6;
  const padBottom = 6;
  const minVal = Math.min(...valid);
  const maxVal = Math.max(...valid);
  const avgVal = Math.round(valid.reduce((a, b) => a + b, 0) / valid.length);
  const scaleMax = Math.max(100, maxVal * 1.12);

  const points = values.map((val, idx) => {
    const x = values.length === 1 ? width / 2 : (idx / (values.length - 1)) * width;
    const clamped = val === null ? scaleMax : val;
    const ratio = clamped / (scaleMax || 1);
    const y = height - padBottom - ratio * (height - padTop - padBottom);
    return { x, y, failed: val === null };
  });

  const linePath = points.reduce((acc, p, i, arr) => {
    if (i === 0) return `M ${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
    const prev = arr[i - 1];
    const cx = ((prev.x + p.x) / 2).toFixed(1);
    return `${acc} C ${cx} ${prev.y.toFixed(1)}, ${cx} ${p.y.toFixed(1)}, ${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
  }, '');

  const last = points[points.length - 1];
  const areaPath = `${linePath} L ${last.x.toFixed(1)} ${height} L ${points[0].x.toFixed(1)} ${height} Z`;

  const latest = valid[valid.length - 1];
  const color = latest >= 250 ? 'var(--v-amber)' : latest >= 120 ? 'var(--v-blue)' : 'var(--v-green)';

  return (
    <div className="overflow-hidden rounded-lg border border-[var(--v-border)] bg-[var(--v-surface-2)]">
      <div className="px-2.5 pt-2">
        <svg viewBox={`0 0 ${width} ${height}`} className="h-12 w-full overflow-visible" aria-label="กราฟค่า Ping">
          <defs>
            <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity="0.28" />
              <stop offset="100%" stopColor={color} stopOpacity="0.0" />
            </linearGradient>
          </defs>
          <line x1="0" y1={height * 0.25} x2={width} y2={height * 0.25} stroke="var(--v-border)" strokeWidth="0.75" strokeDasharray="2 3" />
          <line x1="0" y1={height * 0.65} x2={width} y2={height * 0.65} stroke="var(--v-border)" strokeWidth="0.75" strokeDasharray="2 3" />
          <path d={areaPath} fill={`url(#${gradId})`} />
          <path d={linePath} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          {points.map((p, i) => (p.failed ? <circle key={i} cx={p.x} cy={p.y} r="2.75" fill="var(--v-red)" /> : null))}
          <circle cx={last.x} cy={last.y} r="5.5" fill={color} fillOpacity="0.22" />
          <circle cx={last.x} cy={last.y} r="2.8" fill={color} />
        </svg>
      </div>
      <div className="grid grid-cols-3 divide-x divide-[var(--v-border)] border-t border-[var(--v-border)] bg-[var(--v-surface)]/75 py-1.5 text-center text-[11px]">
        <div>
          <span className="text-[var(--v-muted)]">ต่ำสุด </span>
          <span className="font-mono font-medium tabular-nums text-[var(--v-fg)]">{minVal}ms</span>
        </div>
        <div>
          <span className="text-[var(--v-muted)]">เฉลี่ย </span>
          <span className="font-mono font-medium tabular-nums text-[var(--v-fg)]">{avgVal}ms</span>
        </div>
        <div>
          <span className="text-[var(--v-muted)]">สูงสุด </span>
          <span className="font-mono font-medium tabular-nums text-[var(--v-fg)]">{maxVal}ms</span>
        </div>
      </div>
    </div>
  );
}
