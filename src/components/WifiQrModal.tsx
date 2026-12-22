import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { QrCode, Trash2, X } from 'lucide-react';
import type { WifiQrConfig } from '../types/router';

interface WifiQrModalProps {
  open: boolean;
  onClose: () => void;
  config: WifiQrConfig;
  onSave: (next: WifiQrConfig) => void;
  onClear: () => void;
}

function escapeWifiField(val: string): string {
  return val.replace(/([\\;,:"])/g, '\\$1');
}

export function WifiQrModal({ open, onClose, config, onSave, onClear }: WifiQrModalProps) {
  const [ssid, setSsid] = useState(config.ssid);
  const [password, setPassword] = useState(config.password);
  const [encryption, setEncryption] = useState<'WPA' | 'nopass'>(config.encryption);
  const [dataUrl, setDataUrl] = useState<string>('');

  useEffect(() => {
    setSsid(config.ssid);
    setPassword(config.password);
    setEncryption(config.encryption);
  }, [config]);

  useEffect(() => {
    if (!open || !ssid.trim()) {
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
  }, [open, ssid, password, encryption]);

  if (!open) return null;

  const handleSave = () => {
    onSave({ ssid: ssid.trim(), password, encryption });
    onClose();
  };

  const handleClear = () => {
    setSsid('');
    setPassword('');
    setEncryption('WPA');
    onClear();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-3 backdrop-blur-sm sm:items-center">
      <div className="hig-card w-full max-w-sm rounded-[26px] p-4 shadow-xl">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2 text-[15px] font-semibold">
            <QrCode className="h-4 w-4 text-[var(--hig-blue)]" />
            <span>แชร์ Wi-Fi ผ่าน QR Code</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="ปิด"
            className="flex h-7 w-7 items-center justify-center rounded-full bg-black/[0.06] dark:bg-white/[0.12]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mb-3 flex flex-col items-center justify-center rounded-2xl bg-white p-3">
          {dataUrl ? (
            <img src={dataUrl} alt="Wi-Fi QR Code" className="h-44 w-44" />
          ) : (
            <div className="flex h-44 w-44 items-center justify-center text-center text-[12px] text-zinc-500">
              กรอกชื่อ Wi-Fi (SSID) ด้านล่างเพื่อสร้าง QR Code
            </div>
          )}
        </div>

        <div className="space-y-2">
          <input
            type="text"
            value={ssid}
            onChange={(e) => setSsid(e.target.value)}
            placeholder="ชื่อ Wi-Fi (SSID)"
            className="w-full rounded-xl border border-black/10 bg-black/[0.03] px-3 py-2 text-[13px] outline-none focus:border-[#007AFF] dark:border-white/10 dark:bg-white/[0.06]"
          />

          <div className="grid grid-cols-2 rounded-xl bg-black/[0.06] p-1 text-[12px] dark:bg-white/[0.1]">
            <button
              type="button"
              onClick={() => setEncryption('WPA')}
              className={`rounded-lg py-1 font-medium ${
                encryption === 'WPA' ? 'bg-white text-black shadow-sm dark:bg-[#2C2C2E] dark:text-white' : 'text-[var(--hig-secondary)]'
              }`}
            >
              WPA2 / WPA3
            </button>
            <button
              type="button"
              onClick={() => setEncryption('nopass')}
              className={`rounded-lg py-1 font-medium ${
                encryption === 'nopass' ? 'bg-white text-black shadow-sm dark:bg-[#2C2C2E] dark:text-white' : 'text-[var(--hig-secondary)]'
              }`}
            >
              ไม่ใส่รหัส
            </button>
          </div>

          {encryption === 'WPA' && (
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="รหัสผ่าน Hotspot (เก็บเฉพาะในเครื่อง)"
              className="w-full rounded-xl border border-black/10 bg-black/[0.03] px-3 py-2 text-[13px] outline-none focus:border-[#007AFF] dark:border-white/10 dark:bg-white/[0.06]"
            />
          )}

          <div className="flex gap-2">
            {(ssid || password) && (
              <button
                type="button"
                onClick={handleClear}
                aria-label="ล้างค่าที่บันทึก"
                className="flex items-center justify-center gap-1 rounded-2xl bg-[#FF3B30]/12 px-3.5 py-2.5 text-[13px] font-semibold text-[#FF3B30] active:scale-[0.98]"
              >
                <Trash2 className="h-4 w-4" />
                <span>ล้างค่า</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleSave}
              className="flex-1 rounded-2xl bg-[#007AFF] py-2.5 text-[14px] font-semibold text-white active:scale-[0.98]"
            >
              บันทึกค่าไว้ในเครื่อง
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
