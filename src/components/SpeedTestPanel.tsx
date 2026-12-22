import { useState } from 'react';
import { Play, Trash2 } from 'lucide-react';
import {
  clearSpeedHistory,
  loadSpeedHistory,
  runQuickSpeedTest,
  saveSpeedRecord,
  type SpeedTestRecord
} from '../services/speedTest';

interface SpeedTestPanelProps {
  networkLabel: string;
}

export function SpeedTestPanel({ networkLabel }: SpeedTestPanelProps) {
  const [history, setHistory] = useState<SpeedTestRecord[]>(loadSpeedHistory);
  const [running, setRunning] = useState(false);
  const [stage, setStage] = useState('');

  const latest = history[0] ?? null;

  const handleRun = async () => {
    if (running) return;
    setRunning(true);
    setStage('กำลังเริ่มทดสอบ...');
    try {
      const record = await runQuickSpeedTest(networkLabel, setStage);
      setHistory(saveSpeedRecord(record));
    } finally {
      setRunning(false);
      setStage('');
    }
  };

  const handleClear = () => {
    clearSpeedHistory();
    setHistory([]);
  };

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="truncate font-mono text-[11px] text-[var(--v-muted)]">
          route: {networkLabel}
        </span>
        <button
          type="button"
          onClick={() => void handleRun()}
          disabled={running}
          className="geist-btn-secondary inline-flex min-h-[36px] items-center gap-1.5 rounded-md px-3 text-[12px] font-medium disabled:opacity-50"
        >
          <Play className={`h-3.5 w-3.5 ${running ? 'animate-pulse text-[var(--v-blue)]' : ''}`} />
          <span>{running ? 'กำลังวัด...' : 'วัดสปีด (2 MB)'}</span>
        </button>
      </div>

      {running && stage && (
        <div className="rounded-md border border-[var(--v-blue)]/30 bg-[var(--v-blue)]/10 px-3 py-1.5 text-center font-mono text-[11px] text-[var(--v-blue)]">
          {stage}
        </div>
      )}

      {latest?.error && !running && (
        <div className="rounded-md border border-[#f5a623]/40 bg-[#f5a623]/10 px-3 py-1.5 text-[11px] text-[var(--v-amber)]">
          {latest.error}
        </div>
      )}

      <div className="grid grid-cols-3 divide-x divide-[var(--v-border)] overflow-hidden rounded-md border border-[var(--v-border)] bg-[var(--v-surface-2)]">
        <div className="px-2.5 py-2">
          <div className="text-[11px] text-[var(--v-muted)]">Download</div>
          <div className="mt-0.5 font-mono text-[14px] font-semibold tabular-nums">
            {latest?.downloadMbps != null ? `${latest.downloadMbps}` : '--'}
            <span className="ml-0.5 text-[11px] font-normal text-[var(--v-muted)]">Mbps</span>
          </div>
        </div>

        <div className="px-2.5 py-2">
          <div className="text-[11px] text-[var(--v-muted)]">Jitter</div>
          <div className="mt-0.5 font-mono text-[14px] font-semibold tabular-nums">
            {latest?.jitterMs != null ? `${latest.jitterMs}` : '--'}
            <span className="ml-0.5 text-[11px] font-normal text-[var(--v-muted)]">ms</span>
          </div>
        </div>

        <div className="px-2.5 py-2">
          <div className="text-[11px] text-[var(--v-muted)]">Loss</div>
          <div className="mt-0.5 font-mono text-[14px] font-semibold tabular-nums">
            {latest ? `${latest.packetLossPct}%` : '--'}
          </div>
        </div>
      </div>

      {history.length > 0 && (
        <div className="space-y-1">
          <div className="flex items-center justify-between text-[11px] text-[var(--v-muted)]">
            <span>ประวัติล่าสุด</span>
            <button
              type="button"
              onClick={handleClear}
              className="inline-flex min-h-[32px] items-center gap-1 px-1.5 text-[var(--v-red)]"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>ล้าง</span>
            </button>
          </div>
          <div className="divide-y divide-[var(--v-border)] overflow-hidden rounded-md border border-[var(--v-border)]">
            {history.slice(0, 2).map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between bg-[var(--v-surface)] px-2.5 py-1.5 font-mono text-[11px]"
              >
                <span className="truncate text-[var(--v-muted)]">
                  {new Date(item.testedAt).toLocaleTimeString('th-TH', {
                    hour: '2-digit',
                    minute: '2-digit'
                  })}{' '}
                  • {item.networkLabel}
                </span>
                <span className="ml-2 shrink-0 font-semibold tabular-nums text-[var(--v-fg)]">
                  {item.downloadMbps != null ? `${item.downloadMbps} Mbps` : '—'} ·{' '}
                  {item.avgPingMs != null ? `${item.avgPingMs}ms` : 'ERR'}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
