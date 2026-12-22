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

/**
 * Compact embedded Speed Test view used inside the Watchdog | Speed Test tabbed card.
 */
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
    <div>
      <div className="mb-2.5 flex items-center justify-between gap-2">
        <span className="truncate text-[11px] text-[var(--hig-secondary)]">
          ทดสอบผ่าน {networkLabel}
        </span>
        <button
          type="button"
          onClick={() => void handleRun()}
          disabled={running}
          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-[#007AFF]/14 px-3.5 text-[12px] font-semibold text-[#007AFF] active:scale-95 disabled:opacity-60 dark:bg-[#0A84FF]/18 dark:text-[#0A84FF]"
        >
          <Play className={`h-3.5 w-3.5 ${running ? 'animate-pulse' : ''}`} />
          <span>{running ? 'กำลังวัด...' : 'วัดสปีด (2 MB)'}</span>
        </button>
      </div>

      {running && stage && (
        <div className="mb-2 rounded-xl bg-[#007AFF]/10 px-3 py-1.5 text-center text-[11px] font-medium text-[#007AFF] dark:text-[#0A84FF]">
          {stage}
        </div>
      )}

      {latest?.error && !running && (
        <div className="mb-2 rounded-xl bg-[#FF9500]/14 px-3 py-1.5 text-[11px] text-[#B25000] dark:text-[#FF9F0A]">
          {latest.error}
        </div>
      )}

      <div className="grid grid-cols-3 gap-2">
        <div className="rounded-xl bg-black/[0.03] px-2.5 py-2 dark:bg-white/[0.05]">
          <div className="text-[11px] text-[var(--hig-secondary)]">Download</div>
          <div className="mt-0.5 text-[14px] font-semibold tabular-nums">
            {latest?.downloadMbps != null ? `${latest.downloadMbps}` : '--'}
            <span className="ml-0.5 text-[11px] font-normal text-[var(--hig-secondary)]">Mbps</span>
          </div>
        </div>

        <div className="rounded-xl bg-black/[0.03] px-2.5 py-2 dark:bg-white/[0.05]">
          <div className="text-[11px] text-[var(--hig-secondary)]">Jitter</div>
          <div className="mt-0.5 text-[14px] font-semibold tabular-nums">
            {latest?.jitterMs != null ? `${latest.jitterMs}` : '--'}
            <span className="ml-0.5 text-[11px] font-normal text-[var(--hig-secondary)]">ms</span>
          </div>
        </div>

        <div className="rounded-xl bg-black/[0.03] px-2.5 py-2 dark:bg-white/[0.05]">
          <div className="text-[11px] text-[var(--hig-secondary)]">Loss</div>
          <div className="mt-0.5 text-[14px] font-semibold tabular-nums">
            {latest ? `${latest.packetLossPct}%` : '--'}
          </div>
        </div>
      </div>

      {history.length > 0 && (
        <div className="mt-2.5 space-y-1">
          <div className="flex items-center justify-between text-[11px] text-[var(--hig-secondary)]">
            <span>ประวัติล่าสุด</span>
            <button
              type="button"
              onClick={handleClear}
              className="inline-flex min-h-[32px] items-center gap-1 px-1.5 text-[#FF3B30]"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>ล้าง</span>
            </button>
          </div>
          {history.slice(0, 2).map((item) => (
            <div
              key={item.id}
              className="flex items-center justify-between rounded-lg bg-black/[0.025] px-2.5 py-1.5 text-[11px] dark:bg-white/[0.04]"
            >
              <span className="truncate text-[var(--hig-secondary)]">
                {new Date(item.testedAt).toLocaleTimeString('th-TH', {
                  hour: '2-digit',
                  minute: '2-digit'
                })}{' '}
                • {item.networkLabel}
              </span>
              <span className="ml-2 shrink-0 font-semibold tabular-nums">
                {item.downloadMbps != null ? `${item.downloadMbps} Mbps` : '—'} •{' '}
                {item.avgPingMs != null ? `${item.avgPingMs}ms` : 'Err'}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
