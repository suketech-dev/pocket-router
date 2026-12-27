import { useEffect, useRef, useState } from 'react';
import { BellRing, Cloud, CloudOff, Copy, RefreshCw, RotateCcw } from 'lucide-react';
import {
  buildRemoteMonitorUrl,
  type CloudCredentials,
  type ServiceHealth
} from '../services/cloudService';

interface CloudServicePanelProps {
  creds: CloudCredentials;
  health: ServiceHealth | null;
  lastSyncAt: number | null;
  isSyncing: boolean;
  onToggleSync: (enabled: boolean) => void;
  onSyncNow: () => void;
  onTestAlert: () => void;
  onRotateCredentials: () => void;
}

export function CloudServicePanel({
  creds,
  health,
  lastSyncAt,
  isSyncing,
  onToggleSync,
  onSyncNow,
  onTestAlert,
  onRotateCredentials
}: CloudServicePanelProps) {
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'error'>('idle');
  const [confirmRotate, setConfirmRotate] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => () => {
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
  }, []);

  useEffect(() => {
    if (!confirmRotate) return;
    const t = window.setTimeout(() => setConfirmRotate(false), 3000);
    return () => window.clearTimeout(t);
  }, [confirmRotate]);

  const handleCopyLink = async () => {
    const url = buildRemoteMonitorUrl(creds);
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
      } else {
        const ta = document.createElement('textarea');
        ta.value = url;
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

  const handleRotate = () => {
    if (!confirmRotate) {
      setConfirmRotate(true);
      return;
    }
    setConfirmRotate(false);
    onRotateCredentials();
  };

  const storageLabel =
    health?.storage === 'redis'
      ? 'Upstash Redis'
      : health?.storage === 'memory'
        ? 'Vercel Memory'
        : 'ไม่พบ API';

  return (
    <div className="space-y-3">
      {/* Cloud Sync Master Switch */}
      <div className="flex items-center justify-between gap-3 rounded-lg border border-[var(--v-border)] bg-[var(--v-surface-2)] px-3 py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[var(--v-border)] bg-[var(--v-surface)]">
            {creds.syncEnabled ? (
              <Cloud className="h-4 w-4 text-[var(--v-green)]" />
            ) : (
              <CloudOff className="h-4 w-4 text-[var(--v-muted)]" />
            )}
          </div>
          <div className="min-w-0">
            <div className="text-[13px] font-semibold leading-snug text-[var(--v-fg)]">
              ซิงก์สถานะขึ้นคลาวด์
            </div>
            <div className="truncate text-[12px] text-[var(--v-muted)]">
              {creds.syncEnabled
                ? `ส่งสถานะทุก 30 วิ · ${storageLabel}`
                : 'ปิดอยู่ · ทำงานเฉพาะในเครื่อง'}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => onToggleSync(!creds.syncEnabled)}
          className={`min-h-[44px] shrink-0 rounded-lg px-3.5 text-[12px] font-semibold transition ${
            creds.syncEnabled
              ? 'border border-[var(--v-green)]/45 bg-[var(--v-green)]/10 text-[var(--v-green)]'
              : 'geist-btn-primary'
          }`}
        >
          {creds.syncEnabled ? 'เปิดอยู่' : 'เปิดซิงก์'}
        </button>
      </div>

      {/* Router Identity & Remote Monitor Share Link */}
      <div className="space-y-2.5 rounded-lg border border-[var(--v-border)] bg-[var(--v-surface-2)] p-3">
        <div className="flex items-center justify-between text-[12px]">
          <span className="text-[var(--v-muted)]">รหัสเราเตอร์ (Router ID)</span>
          <span className="font-mono font-semibold text-[var(--v-fg)]">{creds.routerId}</span>
        </div>
        <div className="flex items-center justify-between text-[12px]">
          <span className="text-[var(--v-muted)]">ซิงก์ล่าสุด</span>
          <span className="font-mono tabular-nums text-[var(--v-fg)]">
            {lastSyncAt
              ? new Date(lastSyncAt).toLocaleTimeString('th-TH', {
                  hour: '2-digit',
                  minute: '2-digit',
                  second: '2-digit'
                })
              : 'ยังไม่เคยซิงก์'}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2 pt-1">
          <button
            type="button"
            onClick={() => void handleCopyLink()}
            className="geist-btn-secondary inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg px-3 text-[12px] font-medium"
          >
            <Copy className="h-3.5 w-3.5" />
            <span>
              {copyState === 'copied'
                ? 'คัดลอกลิงก์แล้ว'
                : copyState === 'error'
                  ? 'คัดลอกไม่ได้'
                  : 'ลิงก์ดูระยะไกล'}
            </span>
          </button>

          <button
            type="button"
            onClick={onSyncNow}
            disabled={isSyncing}
            className="geist-btn-secondary inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg px-3 text-[12px] font-medium disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
            <span>{isSyncing ? 'กำลังซิงก์...' : 'ซิงก์ทันที'}</span>
          </button>
        </div>
      </div>

      {/* Backend Service Status */}
      <div className="divide-y divide-[var(--v-border)] overflow-hidden rounded-lg border border-[var(--v-border)] text-[12px]">
        <div className="flex items-center justify-between bg-[var(--v-surface-2)] px-3 py-2.5">
          <span className="text-[var(--v-muted)]">พื้นที่เก็บข้อมูลคลาวด์</span>
          <span
            className={`font-mono font-medium ${
              health?.storage === 'memory'
                ? 'text-[var(--v-amber)]'
                : health?.storage === 'redis'
                  ? 'text-[var(--v-green)]'
                  : 'text-[var(--v-fg)]'
            }`}
          >
            {storageLabel}
          </span>
        </div>
        {health?.storage === 'memory' && (
          <div className="bg-[var(--v-amber)]/10 px-3 py-2 text-[11px] leading-snug text-[var(--v-amber)]">
            โหมด Memory อาจรีเซ็ตเมื่อ cold start — แนะนำตั้ง UPSTASH_REDIS_REST_URL และ TOKEN บน Vercel เพื่อให้ Rate Limit และข้อมูลคงถาวร
          </div>
        )}
        <div className="flex items-center justify-between bg-[var(--v-surface-2)] px-3 py-2.5">
          <span className="text-[var(--v-muted)]">การแจ้งเตือน Webhook</span>
          <span className="font-mono font-medium text-[var(--v-fg)]">
            {health?.webhookConfigured ? 'พร้อมใช้งาน' : 'ยังไม่ได้ตั้งค่า Env'}
          </span>
        </div>
      </div>

      {/* Actions: Test Alert & Rotate Key */}
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={onTestAlert}
          className="geist-btn-secondary inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg px-3 text-[12px] font-medium"
        >
          <BellRing className="h-3.5 w-3.5" />
          <span>ทดสอบ Webhook</span>
        </button>

        <button
          type="button"
          onClick={handleRotate}
          className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border px-3 text-[12px] font-medium ${
            confirmRotate
              ? 'border-[var(--v-red)]/45 bg-[var(--v-red)]/10 text-[var(--v-red)]'
              : 'border-[var(--v-border)] bg-[var(--v-surface)] text-[var(--v-muted)]'
          }`}
        >
          <RotateCcw className="h-3.5 w-3.5" />
          <span>{confirmRotate ? 'แตะซ้ำเพื่อรีเซ็ตคีย์' : 'รีเซ็ตคีย์ใหม่'}</span>
        </button>
      </div>
    </div>
  );
}
