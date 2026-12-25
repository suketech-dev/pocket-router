import { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { Eye, EyeOff, Lock, QrCode, Trash2, Unlock, X } from 'lucide-react';
import {
  clearEncryptedQrVault,
  hasEncryptedQrVault,
  saveEncryptedQrVault,
  unlockEncryptedQrVault
} from '../services/securityMonitor';
import type { WifiQrConfig } from '../types/router';

interface WifiQrModalProps {
  open: boolean;
  onClose: () => void;
  config: WifiQrConfig;
  onSave: (next: WifiQrConfig, encryptedWithPin: boolean) => void;
  onClear: () => void;
  onVaultUnlocked: (cfg: WifiQrConfig) => void;
}

const MAX_PIN_ATTEMPTS = 5;
const LOCKOUT_SECONDS = 30;

function escapeWifiField(val: string): string {
  return val.replace(/([\\;,:"])/g, '\\$1');
}

export function WifiQrModal({
  open,
  onClose,
  config,
  onSave,
  onClear,
  onVaultUnlocked
}: WifiQrModalProps) {
  const [ssid, setSsid] = useState(config.ssid);
  const [password, setPassword] = useState(config.password);
  const [showPassword, setShowPassword] = useState(false);
  const [encryption, setEncryption] = useState<'WPA' | 'nopass'>(config.encryption);
  const [pin, setPin] = useState('');
  const [usePinVault, setUsePinVault] = useState(() => hasEncryptedQrVault() || !config.password);
  const [isLocked, setIsLocked] = useState(() => hasEncryptedQrVault() && !config.ssid);
  const [pinError, setPinError] = useState<string | null>(null);
  const [failedAttempts, setFailedAttempts] = useState(0);
  const [lockoutSec, setLockoutSec] = useState(0);
  const [confirmClear, setConfirmClear] = useState(false);
  const [dataUrl, setDataUrl] = useState<string>('');
  const returnFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    setSsid(config.ssid);
    setPassword(config.password);
    setEncryption(config.encryption);
  }, [config]);

  const latestSsidRef = useRef(config.ssid);
  latestSsidRef.current = config.ssid;

  useEffect(() => {
    if (open) {
      returnFocusRef.current = document.activeElement as HTMLElement | null;
      setPin('');
      setPinError(null);
      setShowPassword(false);
      setConfirmClear(false);
      setIsLocked(hasEncryptedQrVault() && !latestSsidRef.current);
      return;
    }
    returnFocusRef.current?.focus();
    returnFocusRef.current = null;
  }, [open]);

  useEffect(() => {
    if (lockoutSec <= 0) return;
    const t = window.setInterval(() => {
      setLockoutSec((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(t);
  }, [lockoutSec]);

  useEffect(() => {
    if (!confirmClear) return;
    const t = window.setTimeout(() => setConfirmClear(false), 3000);
    return () => window.clearTimeout(t);
  }, [confirmClear]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    if (!open || isLocked || !ssid.trim()) {
      setDataUrl('');
      return;
    }
    const payload =
      encryption === 'nopass'
        ? `WIFI:T:nopass;S:${escapeWifiField(ssid.trim())};;`
        : `WIFI:T:WPA;S:${escapeWifiField(ssid.trim())};P:${escapeWifiField(password)};;`;

    QRCode.toDataURL(payload, { width: 220, margin: 1 })
      .then((url) => setDataUrl(url))
      .catch(() => setDataUrl(''));
  }, [open, isLocked, ssid, password, encryption]);

  if (!open) return null;

  const handleUnlock = async () => {
    if (lockoutSec > 0) {
      setPinError(`กรอกผิดหลายครั้ง กรุณารอ ${lockoutSec} วินาที`);
      return;
    }
    if (pin.length < 4) {
      setPinError('กรอก PIN อย่างน้อย 4 หลัก');
      return;
    }
    try {
      const unlocked = await unlockEncryptedQrVault(pin);
      setSsid(unlocked.ssid);
      setPassword(unlocked.password);
      setEncryption(unlocked.encryption);
      setIsLocked(false);
      setPinError(null);
      setFailedAttempts(0);
      setLockoutSec(0);
      setConfirmClear(false);
      onVaultUnlocked(unlocked);
    } catch {
      const nextFails = failedAttempts + 1;
      if (nextFails >= MAX_PIN_ATTEMPTS) {
        setFailedAttempts(0);
        setLockoutSec(LOCKOUT_SECONDS);
        setPinError(`กรอกผิดครบ ${MAX_PIN_ATTEMPTS} ครั้ง กรุณารอ ${LOCKOUT_SECONDS} วินาที`);
      } else {
        setFailedAttempts(nextFails);
        setPinError(`PIN ไม่ถูกต้อง (เหลืออีก ${MAX_PIN_ATTEMPTS - nextFails} ครั้ง)`);
      }
    }
  };

  const handleSave = async () => {
    const next: WifiQrConfig = { ssid: ssid.trim(), password, encryption };
    if (usePinVault) {
      if (pin.length < 4) {
        setPinError('ตั้ง PIN อย่างน้อย 4 หลัก (แนะนำ 6-8 หลัก) เพื่อเข้ารหัส');
        return;
      }
      try {
        await saveEncryptedQrVault(next, pin);
        onSave(next, true);
        onClose();
      } catch {
        setPinError('เข้ารหัสไม่สำเร็จ (ต้องเปิดผ่าน HTTPS และพื้นที่เครื่องต้องไม่เต็ม)');
      }
      return;
    }
    clearEncryptedQrVault();
    onSave(next, false);
    onClose();
  };

  const handleClear = () => {
    if (!confirmClear) {
      setConfirmClear(true);
      return;
    }
    clearEncryptedQrVault();
    setSsid('');
    setPassword('');
    setEncryption('WPA');
    setPin('');
    setUsePinVault(false);
    setIsLocked(false);
    setFailedAttempts(0);
    setLockoutSec(0);
    setPinError(null);
    setConfirmClear(false);
    onClear();
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 backdrop-blur-sm sm:items-center sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Wi-Fi QR Vault"
        className="geist-card ios-sheet-enter w-full max-w-sm rounded-t-[24px] rounded-b-none px-4 pb-[max(20px,env(safe-area-inset-bottom))] pt-2.5 shadow-2xl sm:rounded-2xl sm:p-4"
      >
        <div className="mx-auto mb-3 h-1.5 w-9 rounded-full bg-[var(--v-border-strong)] sm:hidden" aria-hidden="true" />
        <div className="mb-3 flex items-center justify-between border-b border-[var(--v-border)] pb-2.5">
          <div className="flex items-center gap-2 text-[14px] font-semibold tracking-tight">
            <QrCode className="h-4 w-4 text-[var(--v-fg)]" />
            <span>Wi-Fi QR Vault</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="ปิด"
            className="geist-btn-secondary flex h-11 w-11 items-center justify-center rounded-lg"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {isLocked ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleUnlock();
            }}
            className="space-y-3 py-2"
          >
            <div className="flex flex-col items-center gap-2 text-center">
              <div className="flex h-11 w-11 items-center justify-center rounded-lg border border-[var(--v-border)] bg-[var(--v-surface-2)] text-[var(--v-fg)]">
                <Lock className="h-5 w-5" />
              </div>
              <div className="text-[14px] font-semibold tracking-tight">ปลดล็อก Wi-Fi QR Vault</div>
              <div className="font-mono text-[11px] text-[var(--v-muted)]">
                AES-256-GCM • PBKDF2 120k SHA-256
              </div>
            </div>

            <input
              type="password"
              inputMode="numeric"
              maxLength={8}
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              disabled={lockoutSec > 0}
              placeholder="กรอก PIN (4-8 หลัก)"
              aria-label="PIN ปลดล็อก Wi-Fi QR Vault"
              className="w-full rounded-lg border border-[var(--v-border)] bg-[var(--v-surface-2)] px-3 py-2.5 text-center font-mono text-[15px] tracking-widest outline-none focus:border-[var(--v-fg)] disabled:opacity-50"
            />

            {pinError && (
              <div role="alert" className="text-center text-[12px] font-medium text-[var(--v-red)]">
                {pinError}
              </div>
            )}

            <button
              type="submit"
              disabled={lockoutSec > 0}
              className="geist-btn-primary flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-lg text-[13px] font-medium disabled:opacity-50"
            >
              <Unlock className="h-4 w-4" />
              <span>{lockoutSec > 0 ? `รอปลดล็อก (${lockoutSec}s)` : 'ปลดล็อก'}</span>
            </button>

            <button
              type="button"
              onClick={handleClear}
              className={`flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-lg text-[12px] font-medium ${
                confirmClear
                  ? 'border border-[var(--v-red)]/35 bg-[var(--v-red)]/10 text-[var(--v-red)]'
                  : 'text-[var(--v-muted)]'
              }`}
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>{confirmClear ? 'แตะอีกครั้งเพื่อล้าง Vault ถาวร' : 'ลืม PIN? ล้าง Vault'}</span>
            </button>
          </form>
        ) : (
          <>
            <div className="mb-3 flex flex-col items-center justify-center rounded-lg border border-[var(--v-border)] bg-white p-3">
              {dataUrl ? (
                <img src={dataUrl} alt="Wi-Fi QR Code" className="h-40 w-40" />
              ) : (
                <div className="flex h-40 w-40 items-center justify-center text-center text-[12px] text-zinc-500">
                  กรอกชื่อ Wi-Fi (SSID) ด้านล่างเพื่อสร้าง QR Code
                </div>
              )}
            </div>

            <div className="space-y-2.5">
              <input
                type="text"
                value={ssid}
                onChange={(e) => setSsid(e.target.value)}
                placeholder="ชื่อ Wi-Fi (SSID)"
                aria-label="ชื่อ Wi-Fi (SSID)"
                className="w-full rounded-lg border border-[var(--v-border)] bg-[var(--v-surface-2)] px-3 py-2 text-[13px] outline-none focus:border-[var(--v-fg)]"
              />

              <div
                role="tablist"
                aria-label="ประเภทการเข้ารหัส Wi-Fi"
                className="grid grid-cols-2 border-b border-[var(--v-border)] text-[12px]"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={encryption === 'WPA'}
                  onClick={() => setEncryption('WPA')}
                  className={`min-h-[44px] border-b-2 font-medium transition ${
                    encryption === 'WPA'
                      ? 'border-[var(--v-fg)] text-[var(--v-fg)]'
                      : 'border-transparent text-[var(--v-muted)]'
                  }`}
                >
                  WPA2 / WPA3
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={encryption === 'nopass'}
                  onClick={() => setEncryption('nopass')}
                  className={`min-h-[44px] border-b-2 font-medium transition ${
                    encryption === 'nopass'
                      ? 'border-[var(--v-fg)] text-[var(--v-fg)]'
                      : 'border-transparent text-[var(--v-muted)]'
                  }`}
                >
                  ไม่ใส่รหัส
                </button>
              </div>

              {encryption === 'WPA' && (
                <div className="relative flex items-center">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="รหัสผ่าน Hotspot"
                    aria-label="รหัสผ่าน Hotspot"
                    className="w-full rounded-lg border border-[var(--v-border)] bg-[var(--v-surface-2)] py-2.5 pl-3 pr-12 font-mono text-[13px] outline-none focus:border-[var(--v-fg)]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'ซ่อนรหัสผ่าน' : 'แสดงรหัสผ่าน'}
                    className="absolute right-0.5 flex h-11 w-11 items-center justify-center rounded-lg text-[var(--v-muted)]"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              )}

              <label className="flex min-h-[44px] cursor-pointer items-center justify-between rounded-lg border border-[var(--v-border)] bg-[var(--v-surface-2)] px-3 py-2 text-[12px]">
                <span className="flex items-center gap-1.5 font-medium">
                  <Lock className="h-3.5 w-3.5 text-[var(--v-fg)]" />
                  <span>เข้ารหัสด้วย PIN (AES-256-GCM)</span>
                </span>
                <input
                  type="checkbox"
                  checked={usePinVault}
                  onChange={(e) => {
                    setUsePinVault(e.target.checked);
                    setPinError(null);
                  }}
                  className="h-4 w-4 accent-[var(--v-blue)]"
                />
              </label>

              {usePinVault ? (
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={8}
                  value={pin}
                  onChange={(e) => setPin(e.target.value)}
                  placeholder="ตั้ง PIN (แนะนำ 6-8 หลัก)"
                  aria-label="ตั้ง PIN เข้ารหัส Vault"
                  className="w-full rounded-lg border border-[var(--v-border)] bg-[var(--v-surface-2)] px-3 py-2 font-mono text-[13px] outline-none focus:border-[var(--v-fg)]"
                />
              ) : (
                <div className="rounded-lg border border-[var(--v-amber)]/35 bg-[var(--v-amber)]/10 px-3 py-2 text-[11px] leading-snug text-[var(--v-amber)]">
                  เพื่อความปลอดภัย รหัสผ่านจะไม่ถูกบันทึกลงเครื่องแบบไม่เข้ารหัส (เก็บไว้ใช้เฉพาะรอบนี้เท่านั้น)
                </div>
              )}

              {pinError && (
                <div role="alert" className="text-center text-[11px] font-medium text-[var(--v-red)]">
                  {pinError}
                </div>
              )}

              <div className="flex gap-2 pt-0.5">
                {(ssid || password || hasEncryptedQrVault()) && (
                  <button
                    type="button"
                    onClick={handleClear}
                    aria-label="ล้างค่าที่บันทึก"
                    className="flex min-h-[44px] items-center justify-center gap-1 rounded-lg border border-[var(--v-red)]/35 bg-[var(--v-red)]/10 px-3.5 text-[12px] font-medium text-[var(--v-red)]"
                  >
                    <Trash2 className="h-4 w-4" />
                    <span>{confirmClear ? 'ยืนยันล้าง?' : 'ล้าง'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handleSave()}
                  className="geist-btn-primary min-h-[44px] flex-1 rounded-lg text-[13px] font-medium"
                >
                  {usePinVault ? 'เข้ารหัสและบันทึก' : 'ใช้ชั่วคราว (ไม่เก็บรหัส)'}
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
