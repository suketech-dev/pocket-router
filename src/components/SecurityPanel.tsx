import { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  ExternalLink,
  KeyRound,
  ShieldAlert,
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
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'error'>('idle');
  const [confirmClear, setConfirmClear] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => () => {
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
  }, []);

  useEffect(() => {
    if (!confirmClear) return;
    const t = window.setTimeout(() => setConfirmClear(false), 3000);
    return () => window.clearTimeout(t);
  }, [confirmClear]);

  const handleGenerate = () => {
    const pwd = generateStrongPassword(16);
    setGeneratedPwd(pwd);
    setCopyState('idle');
    onPasswordGenerated(pwd);
  };

  const handleCopy = async () => {
    if (!generatedPwd) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(generatedPwd);
      } else {
        const ta = document.createElement('textarea');
        ta.value = generatedPwd;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand('copy');
        document.body.removeChild(ta);
        if (!ok) throw new Error('copy_failed');
      }
      setCopyState('copied');
    } catch {
      setCopyState('error');
    }
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => {
      setCopyState('idle');
      copyTimerRef.current = null;
    }, 2000);
  };

  const handleClearClick = () => {
    if (!confirmClear) {
      setConfirmClear(true);
      return;
    }
    setConfirmClear(false);
    onClearLogs();
  };

  const ringColor =
    audit.status === 'alert' ? 'var(--v-red)' : audit.status === 'warning' ? 'var(--v-amber)' : 'var(--v-green)';
  const radius = 19;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - audit.score / 100);
  const passedCount = audit.checks.filter((c) => c.passed).length;

  return (
    <div className="space-y-3">
      {/* Circular Score Gauge Banner */}
      <div className="flex items-center justify-between gap-3 rounded-lg border border-[var(--v-border)] bg-[var(--v-surface-2)] px-3 py-2.5">
        <div className="flex items-center gap-3">
          <div className="relative flex h-12 w-12 shrink-0 items-center justify-center">
            <svg viewBox="0 0 48 48" className="h-12 w-12 -rotate-90" aria-hidden="true">
              <circle
                cx="24"
                cy="24"
                r={radius}
                fill="none"
                stroke="var(--v-border-strong)"
                strokeWidth="3.5"
              />
              <circle
                cx="24"
                cy="24"
                r={radius}
                fill="none"
                stroke={ringColor}
                strokeWidth="3.5"
                strokeLinecap="round"
                strokeDasharray={circumference}
                strokeDashoffset={dashOffset}
                className="transition-all duration-500"
              />
            </svg>
            <span className="absolute font-mono text-[12px] font-bold tabular-nums text-[var(--v-fg)]">
              {audit.score}
            </span>
          </div>
          <div>
            <div className="text-[13px] font-semibold leading-snug text-[var(--v-fg)]">
              {audit.status === 'alert'
                ? 'พบความเสี่ยงความปลอดภัย'
                : audit.status === 'warning'
                  ? 'ควรเสริมความปลอดภัย'
                  : 'ความปลอดภัยอยู่ในเกณฑ์ดี'}
            </div>
            <div className="text-[12px] text-[var(--v-muted)]">
              ผ่านการตรวจ {passedCount} จาก {audit.checks.length} รายการ
            </div>
          </div>
        </div>
        <span
          className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
            audit.status === 'alert'
              ? 'border-[var(--v-red)]/35 bg-[var(--v-red)]/10 text-[var(--v-red)]'
              : audit.status === 'warning'
                ? 'border-[#f5a623]/40 bg-[#f5a623]/10 text-[var(--v-amber)]'
                : 'border-[var(--v-green)]/35 bg-[var(--v-green)]/10 text-[var(--v-green)]'
          }`}
        >
          {audit.status === 'alert' ? 'เสี่ยงสูง' : audit.status === 'warning' ? 'ควรตรวจ' : 'ปลอดภัย'}
        </span>
      </div>

      {/* Checklist */}
      <div className="divide-y divide-[var(--v-border)] overflow-hidden rounded-lg border border-[var(--v-border)]">
        {audit.checks.map((c) => (
          <div
            key={c.id}
            className="flex flex-col gap-0.5 bg-[var(--v-surface-2)] px-3 py-2 text-[12px]"
          >
            <div className="flex items-center gap-2">
              {c.passed ? (
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[var(--v-green)]" />
              ) : (
                <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-[var(--v-red)]" />
              )}
              <span className="font-medium text-[var(--v-fg)]">{c.label}</span>
            </div>
            <span className="pl-5 text-[11px] leading-snug text-[var(--v-muted)]">{c.detail}</span>
          </div>
        ))}
      </div>

      {/* Strong Password Generator (CSPRNG) */}
      <div className="rounded-lg border border-[var(--v-border)] bg-[var(--v-surface-2)] p-3">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={handleGenerate}
            className="geist-btn-secondary inline-flex min-h-[44px] items-center gap-1.5 rounded-lg px-3 text-[12px] font-medium"
          >
            <KeyRound className="h-3.5 w-3.5 text-[var(--v-fg)]" />
            <span>สุ่มรหัสผ่าน 16 ตัว</span>
          </button>

          <button
            type="button"
            onClick={onOpenHotspotSettings}
            className="inline-flex min-h-[44px] items-center gap-1 px-2 text-[12px] font-medium text-[var(--v-blue)]"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            <span>ไปเปลี่ยนรหัส</span>
          </button>
        </div>

        {generatedPwd && (
          <div className="mt-2.5 flex items-center justify-between gap-2 rounded-lg border border-[var(--v-border)] bg-[var(--v-surface)] px-3 py-2 font-mono text-[13px]">
            <span className="break-all select-all leading-snug text-[var(--v-fg)]">{generatedPwd}</span>
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="geist-btn-secondary inline-flex min-h-[44px] shrink-0 items-center gap-1 rounded-lg px-2.5 font-sans text-[12px] font-medium"
            >
              <Copy className="h-3.5 w-3.5" />
              <span>
                {copyState === 'copied'
                  ? 'คัดลอกแล้ว'
                  : copyState === 'error'
                    ? 'ไม่ได้'
                    : 'คัดลอก'}
              </span>
            </button>
          </div>
        )}
      </div>

      {/* Recent Security Events */}
      {logs.length > 0 && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[12px] text-[var(--v-muted)]">
            <span>บันทึกความปลอดภัยล่าสุด</span>
            <button
              type="button"
              onClick={handleClearClick}
              className={`inline-flex min-h-[44px] items-center gap-1 rounded-lg px-2 text-[12px] font-medium ${
                confirmClear
                  ? 'border border-[var(--v-red)]/35 bg-[var(--v-red)]/10 text-[var(--v-red)]'
                  : 'text-[var(--v-red)]'
              }`}
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>{confirmClear ? 'แตะอีกครั้งเพื่อล้าง' : 'ล้าง'}</span>
            </button>
          </div>
          <div className="divide-y divide-[var(--v-border)] overflow-hidden rounded-lg border border-[var(--v-border)]">
            {logs.slice(0, 2).map((entry) => (
              <div
                key={entry.id}
                className="flex items-center justify-between bg-[var(--v-surface)] px-3 py-2 text-[12px]"
              >
                <span
                  className={`truncate ${
                    entry.level === 'alert'
                      ? 'font-medium text-[var(--v-red)]'
                      : entry.level === 'warn'
                        ? 'font-medium text-[var(--v-amber)]'
                        : 'text-[var(--v-muted)]'
                  }`}
                >
                  {entry.message}
                </span>
                <span className="ml-2 shrink-0 font-mono text-[11px] text-[var(--v-muted)] tabular-nums">
                  {new Date(entry.timestamp).toLocaleTimeString('th-TH', {
                    hour: '2-digit',
                    minute: '2-digit'
                  })}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
