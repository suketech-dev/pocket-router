import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  ExternalLink,
  Globe,
  HelpCircle,
  KeyRound,
  Lock,
  Pencil,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserX
} from 'lucide-react';
import type { ConnectedDevice } from '../types/router';
import { copyToClipboard } from '../utils/clipboard';
import {
  checkNetworkPrivacy,
  estimatePasswordEntropyBits,
  generateStrongPassword,
  getDeviceKey,
  type NetworkPrivacyReport,
  type PasswordLength,
  type SecurityAudit,
  type SecurityLogEntry,
  type TrustedDevice
} from '../services/securityMonitor';

interface SecurityPanelProps {
  audit: SecurityAudit;
  logs: SecurityLogEntry[];
  trustedDevices: TrustedDevice[];
  onClearLogs: () => void;
  onPasswordGenerated: (pwd: string, length: PasswordLength) => void;
  onMarkPasswordRotated: () => void;
  onTrustDevice: (dev: ConnectedDevice) => void;
  onRenameTrusted: (key: string, label: string) => void;
  onRevokeTrusted: (key: string) => void;
  onOpenHotspotSettings: () => void;
  onOpenQrVault: () => void;
}

const PWD_LENGTHS: PasswordLength[] = [12, 16, 20, 24];

function maskIpAddress(ip: string): string {
  if (ip.includes(':')) {
    const parts = ip.split(':');
    return `${parts.slice(0, 2).join(':')}:••••:••••`;
  }
  const octets = ip.split('.');
  if (octets.length === 4) {
    return `${octets[0]}.${octets[1]}.•••.•••`;
  }
  return '•••.•••';
}

export function SecurityPanel({
  audit,
  logs,
  trustedDevices,
  onClearLogs,
  onPasswordGenerated,
  onMarkPasswordRotated,
  onTrustDevice,
  onRenameTrusted,
  onRevokeTrusted,
  onOpenHotspotSettings,
  onOpenQrVault
}: SecurityPanelProps) {
  const [pwdLength, setPwdLength] = useState<PasswordLength>(16);
  const [generatedPwd, setGeneratedPwd] = useState<string | null>(null);
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'error'>('idle');
  const [logCopyState, setLogCopyState] = useState<'idle' | 'copied'>('idle');
  const [logFilter, setLogFilter] = useState<'all' | 'alert' | 'warn'>('all');
  const [confirmClear, setConfirmClear] = useState(false);
  const [privacyReport, setPrivacyReport] = useState<NetworkPrivacyReport | null>(null);
  const [checkingPrivacy, setCheckingPrivacy] = useState(false);
  const [revealIp, setRevealIp] = useState(false);
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [editLabel, setEditLabel] = useState('');

  const copyTimerRef = useRef<number | null>(null);
  const logCopyTimerRef = useRef<number | null>(null);

  useEffect(() => () => {
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    if (logCopyTimerRef.current !== null) window.clearTimeout(logCopyTimerRef.current);
  }, []);

  useEffect(() => {
    if (!confirmClear) return;
    const t = window.setTimeout(() => setConfirmClear(false), 3000);
    return () => window.clearTimeout(t);
  }, [confirmClear]);



  const handleGenerate = () => {
    const pwd = generateStrongPassword(pwdLength);
    setGeneratedPwd(pwd);
    setCopyState('idle');
    onPasswordGenerated(pwd, pwdLength);
  };

  const handleCopyPwd = async () => {
    if (!generatedPwd) return;
    const ok = await copyToClipboard(generatedPwd);
    setCopyState(ok ? 'copied' : 'error');
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => {
      setCopyState('idle');
      copyTimerRef.current = null;
    }, 2000);
  };

  const handleCheckPrivacy = async () => {
    if (checkingPrivacy) return;
    setCheckingPrivacy(true);
    try {
      const report = await checkNetworkPrivacy();
      setPrivacyReport(report);
    } finally {
      setCheckingPrivacy(false);
    }
  };

  const handleCopyLogs = async () => {
    const text = logs
      .map(
        (e) =>
          `[${new Date(e.timestamp).toLocaleString('th-TH')}] [${e.level.toUpperCase()}] ${e.message}`
      )
      .join('\n');
    const ok = await copyToClipboard(text);
    if (ok) {
      setLogCopyState('copied');
      if (logCopyTimerRef.current !== null) window.clearTimeout(logCopyTimerRef.current);
      logCopyTimerRef.current = window.setTimeout(() => {
        setLogCopyState('idle');
        logCopyTimerRef.current = null;
      }, 2000);
    }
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
    audit.status === 'alert'
      ? 'var(--v-red)'
      : audit.status === 'warning'
        ? 'var(--v-amber)'
        : 'var(--v-green)';
  const radius = 19;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - audit.score / 100);
  const passedCount = audit.checks.filter((c) => c.passed).length;
  const entropyBits = generatedPwd ? estimatePasswordEntropyBits(generatedPwd) : 0;

  const filteredLogs = logs.filter((entry) => {
    if (logFilter === 'all') return true;
    return entry.level === logFilter;
  });

  return (
    <div className="space-y-3">
      {/* Circular Score Gauge Banner */}
      <div className="flex items-center justify-between gap-3 rounded-xl border border-[var(--v-border)] bg-[var(--v-surface-2)] px-3.5 py-3">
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
                : audit.clientsStatus === 'unreadable'
                  ? 'ตรวจไม่ได้บางส่วน'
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
                ? 'border-[var(--v-amber)]/40 bg-[var(--v-amber)]/10 text-[var(--v-amber)]'
                : 'border-[var(--v-green)]/35 bg-[var(--v-green)]/10 text-[var(--v-green)]'
          }`}
        >
          {audit.status === 'alert'
            ? 'เสี่ยงสูง'
            : audit.clientsStatus === 'unreadable'
              ? 'ตรวจไม่ได้'
              : audit.status === 'warning'
                ? 'ควรตรวจ'
                : 'ปลอดภัย'}
        </span>
      </div>

      {/* Intruder Quick-Action Alert Card */}
      {audit.unknownDevices.length > 0 && (
        <div
          role="alert"
          className="space-y-2 rounded-xl border border-[var(--v-red)]/35 bg-[var(--v-red)]/10 p-3"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-[12px] font-semibold text-[var(--v-red)]">
              <ShieldAlert className="h-4 w-4 shrink-0" />
              <span>พบอุปกรณ์แปลกปลอม {audit.unknownDevices.length} เครื่อง</span>
            </div>
            <button
              type="button"
              onClick={onOpenHotspotSettings}
              className="inline-flex min-h-[44px] items-center gap-1 rounded-lg px-2 text-[11px] font-medium text-[var(--v-red)] underline underline-offset-2"
            >
              <span>เปลี่ยนรหัสตัดการเชื่อมต่อ</span>
            </button>
          </div>
          <div className="space-y-1.5">
            {audit.unknownDevices.map((dev) => {
              const key = getDeviceKey(dev);
              return (
                <div
                  key={key}
                  className="flex items-center justify-between gap-2 rounded-lg border border-[var(--v-border)] bg-[var(--v-surface)] px-2.5 py-1.5"
                >
                  <div className="min-w-0 font-mono text-[11px]">
                    <div className="truncate font-semibold text-[var(--v-fg)]">{dev.ip}</div>
                    <div className="truncate text-[11px] text-[var(--v-muted)]">
                      {dev.mac ?? 'ไม่ทราบ MAC'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onTrustDevice(dev)}
                    className="geist-btn-secondary inline-flex min-h-[44px] shrink-0 items-center gap-1 rounded-lg px-2.5 text-[11px] font-medium"
                  >
                    <UserCheck className="h-3.5 w-3.5 text-[var(--v-green)]" />
                    <span>เชื่อถือ</span>
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 5-Point Security Audit Checklist */}
      <div className="divide-y divide-[var(--v-border)] overflow-hidden rounded-xl border border-[var(--v-border)]">
        {audit.checks.map((c) => (
          <div
            key={c.id}
            className="flex flex-col gap-0.5 bg-[var(--v-surface-2)] px-3 py-2.5 text-[12px]"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                {c.severity === 'ok' ? (
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[var(--v-green)]" />
                ) : c.severity === 'unknown' ? (
                  <HelpCircle className="h-3.5 w-3.5 shrink-0 text-[var(--v-amber)]" />
                ) : c.severity === 'warn' ? (
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[var(--v-amber)]" />
                ) : (
                  <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-[var(--v-red)]" />
                )}
                <span className="truncate font-medium text-[var(--v-fg)]">{c.label}</span>
              </div>
              {c.id === 'vault' && !c.passed && (
                <button
                  type="button"
                  onClick={onOpenQrVault}
                  className="inline-flex min-h-[44px] shrink-0 items-center gap-1 px-1.5 text-[11px] font-medium text-[var(--v-blue)]"
                >
                  <Lock className="h-3 w-3" />
                  <span>ตั้ง PIN</span>
                </button>
              )}
              {c.id === 'rotation' && !c.passed && (
                <button
                  type="button"
                  onClick={onMarkPasswordRotated}
                  className="inline-flex min-h-[44px] shrink-0 items-center gap-1 px-1.5 text-[11px] font-medium text-[var(--v-blue)]"
                >
                  <span>บันทึกเปลี่ยนแล้ว</span>
                </button>
              )}
            </div>
            <span className="pl-5 text-[11px] leading-snug text-[var(--v-muted)]">{c.detail}</span>
          </div>
        ))}
      </div>

      {/* Strong Password Generator (Unbiased CSPRNG + Entropy Meter) */}
      <div className="space-y-2.5 rounded-xl border border-[var(--v-border)] bg-[var(--v-surface-2)] p-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[12px] font-semibold text-[var(--v-fg)]">สร้างรหัสผ่าน Hotspot (CSPRNG)</span>
          <div
            role="group"
            aria-label="เลือกความยาวรหัสผ่าน"
            className="grid grid-cols-4 rounded-lg border border-[var(--v-border)] bg-[var(--v-surface)] p-0.5"
          >
            {PWD_LENGTHS.map((len) => {
              const selected = pwdLength === len;
              return (
                <button
                  key={len}
                  type="button"
                  onClick={() => setPwdLength(len)}
                  aria-pressed={selected}
                  className={`min-h-[44px] rounded-md px-2 font-mono text-[11px] font-medium transition ${
                    selected
                      ? 'bg-[var(--v-fg)] text-[var(--v-bg)]'
                      : 'text-[var(--v-muted)] hover:text-[var(--v-fg)]'
                  }`}
                >
                  {len}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={handleGenerate}
            className="geist-btn-primary inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-lg px-3 text-[12px] font-semibold"
          >
            <KeyRound className="h-3.5 w-3.5" />
            <span>สุ่มรหัสผ่าน {pwdLength} ตัว</span>
          </button>

          <button
            type="button"
            onClick={onOpenHotspotSettings}
            className="geist-btn-secondary inline-flex min-h-[44px] shrink-0 items-center gap-1 rounded-lg px-3 text-[12px] font-medium text-[var(--v-blue)]"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            <span>ตั้งค่า Hotspot</span>
          </button>
        </div>

        {generatedPwd && (
          <div className="space-y-1.5 rounded-lg border border-[var(--v-border)] bg-[var(--v-surface)] p-2.5">
            <div className="flex items-center justify-between gap-2 font-mono text-[13px]">
              <span className="break-all select-all leading-snug text-[var(--v-fg)]">
                {generatedPwd}
              </span>
              <button
                type="button"
                onClick={() => void handleCopyPwd()}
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
            <div className="flex items-center justify-between text-[11px] text-[var(--v-muted)]">
              <span className="font-mono">ความแข็งแรง ~{entropyBits} bits (A-Z, a-z, 0-9, สัญลักษณ์)</span>
              <button
                type="button"
                onClick={onMarkPasswordRotated}
                className="inline-flex min-h-[44px] items-center px-1 font-medium text-[var(--v-green)]"
              >
                <span>ใช้รหัสนี้แล้ว</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Public IP & Network Privacy Check */}
      <div className="space-y-2 rounded-xl border border-[var(--v-border)] bg-[var(--v-surface-2)] p-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-[12px] font-semibold text-[var(--v-fg)]">
            <Globe className="h-3.5 w-3.5 text-[var(--v-blue)]" />
            <span>ตรวจ Public IP และความเป็นส่วนตัว</span>
          </div>
          <button
            type="button"
            onClick={() => void handleCheckPrivacy()}
            disabled={checkingPrivacy}
            className="geist-btn-secondary inline-flex min-h-[44px] items-center gap-1.5 rounded-lg px-3 text-[12px] font-medium disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${checkingPrivacy ? 'animate-spin' : ''}`} />
            <span>{checkingPrivacy ? 'กำลังตรวจ...' : 'ตรวจ IP'}</span>
          </button>
        </div>

        {privacyReport && (
          <div className="rounded-lg border border-[var(--v-border)] bg-[var(--v-surface)] px-3 py-2 text-[11px]">
            {privacyReport.error ? (
              <div className="text-[var(--v-amber)]">{privacyReport.error}</div>
            ) : (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[var(--v-muted)]">Public IP</span>
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono font-semibold text-[var(--v-fg)]">
                      {privacyReport.publicIp
                        ? revealIp
                          ? privacyReport.publicIp
                          : maskIpAddress(privacyReport.publicIp)
                        : '—'}
                    </span>
                    {privacyReport.publicIp && (
                      <button
                        type="button"
                        onClick={() => setRevealIp((v) => !v)}
                        aria-label={revealIp ? 'ซ่อน IP' : 'แสดง IP เต็ม'}
                        className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-[var(--v-muted)] hover:text-[var(--v-fg)]"
                      >
                        {revealIp ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                      </button>
                    )}
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2 font-mono text-[var(--v-muted)]">
                  <span>ตำแหน่ง / ASN</span>
                  <span className="text-right text-[var(--v-fg)]">
                    {[privacyReport.city, privacyReport.country].filter(Boolean).join(', ') || '—'}
                    {privacyReport.asn ? ` · AS${privacyReport.asn}` : ''}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 font-mono text-[var(--v-muted)]">
                  <span>การเชื่อมต่อ</span>
                  <span className="text-[var(--v-green)]">
                    {privacyReport.tlsActive ? 'HTTPS เข้ารหัส' : 'Local'}
                    {privacyReport.colo ? ` · CF ${privacyReport.colo}` : ''}
                  </span>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Trusted Devices Allowlist Manager */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-[12px] text-[var(--v-muted)]">
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck className="h-3.5 w-3.5 text-[var(--v-green)]" />
            <span>อุปกรณ์ที่เชื่อถือ ({trustedDevices.length})</span>
          </span>
        </div>
        {trustedDevices.length === 0 ? (
          <div className="rounded-lg border border-dashed border-[var(--v-border)] px-3 py-2.5 text-center text-[11px] text-[var(--v-muted)]">
            ยังไม่มีอุปกรณ์ในรายการเชื่อถือ (เพิ่มได้จากแท็บอุปกรณ์หรือเมื่อพบเครื่องเชื่อมต่อ)
          </div>
        ) : (
          <div className="divide-y divide-[var(--v-border)] overflow-hidden rounded-xl border border-[var(--v-border)]">
            {trustedDevices.map((item) => {
              const isEditing = editingKey === item.key;
              return (
                <div
                  key={item.key}
                  className="flex items-center justify-between gap-2 bg-[var(--v-surface)] px-3 py-2"
                >
                  {isEditing ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (editLabel.trim()) onRenameTrusted(item.key, editLabel);
                        setEditingKey(null);
                      }}
                      className="flex flex-1 items-center gap-1.5"
                    >
                      <input
                        type="text"
                        maxLength={32}
                        autoFocus
                        value={editLabel}
                        onChange={(e) => setEditLabel(e.target.value)}
                        placeholder="ตั้งชื่ออุปกรณ์ (เช่น iPad)"
                        aria-label="ชื่ออุปกรณ์ที่เชื่อถือ"
                        className="min-h-[44px] min-w-0 flex-1 rounded-lg border border-[var(--v-border-strong)] bg-[var(--v-surface-2)] px-2.5 text-[12px] outline-none focus:border-[var(--v-fg)]"
                      />
                      <button
                        type="submit"
                        className="geist-btn-primary min-h-[44px] shrink-0 rounded-lg px-3 text-[11px] font-semibold"
                      >
                        บันทึก
                      </button>
                    </form>
                  ) : (
                    <>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[12px] font-medium text-[var(--v-fg)]">
                          {item.label || item.ip}
                        </div>
                        <div className="truncate font-mono text-[11px] text-[var(--v-muted)]">
                          {item.mac ?? item.ip}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-0.5">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingKey(item.key);
                            setEditLabel(item.label || item.ip);
                          }}
                          aria-label={`แก้ชื่อ ${item.label || item.ip}`}
                          className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-[var(--v-muted)] hover:text-[var(--v-fg)]"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onRevokeTrusted(item.key)}
                          aria-label={`ลบ ${item.label || item.ip} ออกจากรายการเชื่อถือ`}
                          className="inline-flex min-h-[44px] shrink-0 items-center gap-1 rounded-lg px-2 text-[11px] font-medium text-[var(--v-red)]"
                        >
                          <UserX className="h-3.5 w-3.5" />
                          <span>ถอดออก</span>
                        </button>
                      </div>
                    </>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Filterable Security Events Log */}
      {logs.length > 0 && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-[var(--v-muted)]">
            <span>บันทึกความปลอดภัย ({filteredLogs.length})</span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => void handleCopyLogs()}
                className="inline-flex min-h-[44px] items-center gap-1 rounded-lg px-2 text-[11px] font-medium text-[var(--v-muted)] hover:text-[var(--v-fg)]"
              >
                <Copy className="h-3.5 w-3.5" />
                <span>{logCopyState === 'copied' ? 'คัดลอกแล้ว' : 'คัดลอก'}</span>
              </button>
              <button
                type="button"
                onClick={handleClearClick}
                className={`inline-flex min-h-[44px] items-center gap-1 rounded-lg px-2 text-[11px] font-medium ${
                  confirmClear
                    ? 'border border-[var(--v-red)]/35 bg-[var(--v-red)]/10 text-[var(--v-red)]'
                    : 'text-[var(--v-red)]'
                }`}
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>{confirmClear ? 'แตะอีกครั้งเพื่อล้าง' : 'ล้าง'}</span>
              </button>
            </div>
          </div>

          <div
            role="group"
            aria-label="กรองระดับบันทึกความปลอดภัย"
            className="grid grid-cols-3 rounded-lg border border-[var(--v-border)] bg-[var(--v-surface-2)] p-0.5"
          >
            {(
              [
                { id: 'all', label: 'ทั้งหมด' },
                { id: 'alert', label: 'แจ้งเตือน' },
                { id: 'warn', label: 'เฝ้าระวัง' }
              ] as const
            ).map((tab) => {
              const selected = logFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setLogFilter(tab.id)}
                  aria-pressed={selected}
                  className={`min-h-[44px] rounded-md text-[11px] font-medium transition ${
                    selected
                      ? 'bg-[var(--v-fg)] text-[var(--v-bg)]'
                      : 'text-[var(--v-muted)] hover:text-[var(--v-fg)]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div className="divide-y divide-[var(--v-border)] overflow-hidden rounded-xl border border-[var(--v-border)]">
            {filteredLogs.length === 0 ? (
              <div className="bg-[var(--v-surface)] px-3 py-3 text-center text-[11px] text-[var(--v-muted)]">
                ไม่มีรายการในหมวดนี้
              </div>
            ) : (
              filteredLogs.slice(0, 6).map((entry) => (
                <div
                  key={entry.id}
                  className="flex items-center justify-between gap-2 bg-[var(--v-surface)] px-3 py-2 text-[12px]"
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
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
