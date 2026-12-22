import { useState } from 'react';
import { Gauge, Play, Trash2 } from 'lucide-react';
import {
  clearSpeedHistory,
  loadSpeedHistory,
  runQuickSpeedTest,
  saveSpeedRecord,
  type SpeedTestRecord
} from '../services/speedTest';

interface SpeedTestCardProps {
  networkLabel: string;
}

export function SpeedTestCard({ networkLabel }: SpeedTestCardProps) {
  const [history, setHistory] = useState<SpeedTestRecord[]>(loadSpeedHistory);
  const [running, setRunning] = useState(false);
  const [stage, setStage] = useState<string>('');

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
    <section className="hig-card rounded-[22px] p-4 shadow-sm">
      <div className="mb-2.5 flex items-center justify-between">
        <div className="flex items-center gap-2 text-[13px] font-medium text-[var(--hig-secondary)]">
          <Gauge className="h-4 w-4 text-[var(--hig-blue)]" />
          <span>ทดสอบความเร็ว & Jitter</span>
        </div>

        <button
          type="button"
          onClick={() => void handleRun()}
          disabled={running}
          className="inline-flex items-center gap-1 rounded-full bg-[#007AFF] px-3 py-1 text-[11px] font-semibold text-white active:scale-95 disabled:opacity-60"
        >
          <Play className={`h-3 w-3 ${running ? 'animate-pulse' : ''}`} />
          <span>{running ? 'กำลังวัด...' : 'วัดสปีด (2 MB)'}</span>
        </button>
      </div>

      {running && stage && (
        <div className="mb-2.5 rounded-xl bg-[#007AFF]/10 px-3 py-2 text-center text-[11px] font-medium text-[#007AFF] dark:text-[#0A84FF]">
          {stage}
        </div>
      )}

      <div className="grid grid-cols-3 gap-2">
        <div className="rounded-xl bg-black/[0.03] px-2.5 py-2 dark:bg-white/[0.05]">
          <div className="text-[10px] text-[var(--hig-secondary)]">Download</div>
          <div className="mt-0.5 text-[14px] font-semibold tabular-nums">
            {latest?.downloadMbps != null ? `${latest.downloadMbps}` : '--'}
            <span className="ml-0.5 text-[10px] font-normal text-[var(--hig-secondary)]">Mbps</span>
          </div>
        </div>

        <div className="rounded-xl bg-black/[0.03] px-2.5 py-2 dark:bg-white/[0.05]">
          <div className="text-[10px] text-[var(--hig-secondary)]">Jitter</div>
          <div className="mt-0.5 text-[14px] font-semibold tabular-nums">
            {latest?.jitterMs != null ? `${latest.jitterMs}` : '--'}
            <span className="ml-0.5 text-[10px] font-normal text-[var(--hig-secondary)]">ms</span>
          </div>
        </div>

        <div className="rounded-xl bg-black/[0.03] px-2.5 py-2 dark:bg-white/[0.05]">
          <div className="text-[10px] text-[var(--hig-secondary)]">Packet Loss</div>
          <div className="mt-0.5 text-[14px] font-semibold tabular-nums">
            {latest ? `${latest.packetLossPct}%` : '--'}
          </div>
        </div>
      </div>

      {history.length > 0 && (
        <div className="mt-2.5 space-y-1">
          <div className="flex items-center justify-between text-[10px] text-[var(--hig-secondary)]">
            <span>ประวัติล่าสุด (เปรียบเทียบจุดวาง/ย่านคลื่น)</span>
            <button
              type="button"
              onClick={handleClear}
              className="inline-flex items-center gap-0.5 text-[#FF3B30]"
            >
              <Trash2 className="h-3 w-3" />
              <span>ล้าง</span>
            </button>
          </div>
          {history.slice(0, 3).map((item) => (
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
    </section>
  );
}
