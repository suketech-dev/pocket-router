import { useState } from 'react';
import {
  CheckCircle2,
  Copy,
  ExternalLink,
  KeyRound,
  ShieldAlert,
  ShieldCheck,
  Trash2
} from 'lucide-react';
import {
  generateStrongPassword,
  type SecurityAudit,
  type SecurityLogEntry
} from '../services/securityMonitor';

interface SecurityPanelProps {
  audit: SecurityAudit;
  logs: SecurityLogEntry[];
  onClearLogs: () => void;
  onPasswordGenerated: (pwd: string) => void;
  onOpenHotspotSettings: () => void;
}

export function SecurityPanel({
  audit,
  logs,
  onClearLogs,
  onPasswordGenerated,
  onOpenHotspotSettings
}: SecurityPanelProps) {
  const [generatedPwd, setGeneratedPwd] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const handleGenerate = () => {
    const pwd = generateStrongPassword(16);
    setGeneratedPwd(pwd);
    setCopied(false);
    onPasswordGenerated(pwd);
  };

  const handleCopy = async () => {
    if (!generatedPwd) return;
    try {
      await navigator.clipboard.writeText(generatedPwd);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // clipboard fallback ignored
    }
  };

  const statusTone =
    audit.status === 'alert'
      ? 'bg-[#FF3B30]/14 text-[#D70015] dark:text-[#FF453A]'
      : audit.status === 'warning'
        ? 'bg-[#FF9500]/14 text-[#B25000] dark:text-[#FF9F0A]'
        : 'bg-[#34C759]/14 text-[#248A3D] dark:text-[#30D158]';

  return (
    <div className="space-y-2.5">
      {/* Score & Status Summary */}
      <div className={`flex items-center justify-between rounded-2xl px-3 py-2 ${statusTone}`}>
        <div className="flex items-center gap-2">
          {audit.status === 'safe' ? (
            <ShieldCheck className="h-4 w-4 shrink-0" />
          ) : (
            <ShieldAlert className="h-4 w-4 shrink-0" />
          )}
          <div className="text-[12px] font-semibold">
            {audit.status === 'alert'
              ? 'พบความเสี่ยงความปลอดภัย'
              : audit.status === 'warning'
                ? 'ควรเพิ่มความปลอดภัย'
                : 'ความปลอดภัยอยู่ในเกณฑ์ดี'}
          </div>
        </div>
        <span className="text-[13px] font-bold tabular-nums">{audit.score}/100</span>
      </div>

      {/* Checklist */}
      <div className="space-y-1">
        {audit.checks.map((c) => (
          <div
            key={c.id}
            className="flex items-center justify-between rounded-xl bg-black/[0.03] px-2.5 py-1.5 text-[11px] dark:bg-white/[0.05]"
          >
            <div className="flex min-w-0 items-center gap-1.5">
              {c.passed ? (
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#34C759]" />
              ) : (
                <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-[#FF3B30]" />
              )}
              <span className="font-medium">{c.label}</span>
            </div>
            <span className="ml-2 truncate text-[var(--hig-secondary)]">{c.detail}</span>
          </div>
        ))}
      </div>

      {/* Strong Password Generator (CSPRNG) */}
      <div className="rounded-xl bg-black/[0.03] p-2.5 dark:bg-white/[0.05]">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={handleGenerate}
            className="inline-flex min-h-[34px] items-center gap-1.5 rounded-full bg-[#007AFF]/14 px-3 text-[11px] font-semibold text-[#007AFF] active:scale-95 dark:bg-[#0A84FF]/18 dark:text-[#0A84FF]"
          >
            <KeyRound className="h-3.5 w-3.5" />
            <span>สุ่มรหัส 16 ตัว (CSPRNG)</span>
          </button>

          <button
            type="button"
            onClick={onOpenHotspotSettings}
            className="inline-flex min-h-[34px] items-center gap-1 px-1.5 text-[11px] font-medium text-[var(--hig-blue)]"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            <span>เปลี่ยนรหัส</span>
          </button>
        </div>

        {generatedPwd && (
          <div className="mt-2 flex items-center justify-between gap-2 rounded-lg bg-black/[0.05] px-2.5 py-1.5 font-mono text-[12px] dark:bg-white/[0.08]">
            <span className="truncate select-all">{generatedPwd}</span>
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="inline-flex shrink-0 items-center gap-1 font-sans text-[11px] font-semibold text-[var(--hig-blue)]"
            >
              <Copy className="h-3.5 w-3.5" />
              <span>{copied ? 'คัดลอกแล้ว' : 'คัดลอก'}</span>
            </button>
          </div>
        )}
      </div>

      {/* Recent Security Events */}
      {logs.length > 0 && (
        <div className="space-y-1">
          <div className="flex items-center justify-between text-[11px] text-[var(--hig-secondary)]">
            <span>บันทึกความปลอดภัยล่าสุด</span>
            <button
              type="button"
              onClick={onClearLogs}
              className="inline-flex min-h-[28px] items-center gap-1 px-1 text-[#FF3B30]"
            >
              <Trash2 className="h-3 w-3" />
              <span>ล้าง</span>
            </button>
          </div>
          {logs.slice(0, 2).map((entry) => (
            <div
              key={entry.id}
              className="flex items-center justify-between rounded-lg bg-black/[0.025] px-2.5 py-1 text-[11px] dark:bg-white/[0.04]"
            >
              <span
                className={`truncate ${
                  entry.level === 'alert'
                    ? 'font-medium text-[#FF3B30]'
                    : entry.level === 'warn'
                      ? 'text-[#FF9500]'
                      : 'text-[var(--hig-secondary)]'
                }`}
              >
                {entry.message}
              </span>
              <span className="ml-2 shrink-0 text-[var(--hig-secondary)] tabular-nums">
                {new Date(entry.timestamp).toLocaleTimeString('th-TH', {
                  hour: '2-digit',
                  minute: '2-digit'
                })}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
