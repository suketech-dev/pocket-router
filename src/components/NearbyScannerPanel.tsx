import { useEffect, useMemo, useState } from 'react';
import { Bluetooth, Radio, Radar, Trash2, Wifi } from 'lucide-react';
import {
  isWebBluetoothSupported,
  loadKnownNearbyIds,
  loadNearbyDevices,
  mergeNearbyDevices,
  saveKnownNearbyIds,
  saveNearbyDevices,
  scanBluetoothNearby,
  scanWifiNearby
} from '../services/nearbyScanner';
import type { NearbyDevice } from '../types/router';

interface NearbyScannerPanelProps {
  nearby24GhzAps: number;
  nearby5GhzAps: number;
  onRefreshRf: () => void;
  onNotice: (msg: string) => void;
}

type NearbyFilter = 'all' | 'bluetooth' | 'wifi';

export function NearbyScannerPanel({
  nearby24GhzAps,
  nearby5GhzAps,
  onRefreshRf,
  onNotice
}: NearbyScannerPanelProps) {
  const [devices, setDevices] = useState<NearbyDevice[]>(loadNearbyDevices);
  const [knownIds, setKnownIds] = useState<string[]>(loadKnownNearbyIds);
  const [filter, setFilter] = useState<NearbyFilter>('all');
  const [isScanningBt, setIsScanningBt] = useState(false);
  const [isScanningWifi, setIsScanningWifi] = useState(false);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);

  const btSupported = isWebBluetoothSupported();
  const knownSet = useMemo(() => new Set(knownIds), [knownIds]);

  useEffect(() => {
    if (!confirmClear) return;
    const t = window.setTimeout(() => setConfirmClear(false), 3000);
    return () => window.clearTimeout(t);
  }, [confirmClear]);

  const filtered = useMemo(() => {
    if (filter === 'bluetooth') return devices.filter((d) => d.kind === 'bluetooth');
    if (filter === 'wifi') return devices.filter((d) => d.kind === 'wifi_24' || d.kind === 'wifi_5');
    return devices;
  }, [devices, filter]);

  const handleScanBluetooth = async () => {
    if (isScanningBt) return;
    setIsScanningBt(true);
    setStatusNote(null);
    try {
      const res = await scanBluetoothNearby();
      if (res.device) {
        const next = mergeNearbyDevices(devices, [res.device]);
        setDevices(next);
        saveNearbyDevices(next);
        onNotice(`พบอุปกรณ์ Bluetooth: ${res.device.name}`);
      } else if (res.error) {
        setStatusNote(res.error);
        onNotice('ไม่สามารถเปิดสแกน Bluetooth ได้');
      }
    } finally {
      setIsScanningBt(false);
    }
  };

  const handleScanWifi = async () => {
    if (isScanningWifi) return;
    setIsScanningWifi(true);
    setStatusNote(null);
    onRefreshRf();
    try {
      const res = await scanWifiNearby();
      if (res.devices.length > 0) {
        const next = mergeNearbyDevices(devices, res.devices);
        setDevices(next);
        saveNearbyDevices(next);
        onNotice(`พบสัญญาณ Wi-Fi รอบข้าง ${res.devices.length} จุด`);
      } else {
        onNotice(`อัปเดตสภาพแวดล้อม Wi-Fi แล้ว (2.4G: ${nearby24GhzAps} · 5G: ${nearby5GhzAps})`);
      }
      if (res.note) setStatusNote(res.note);
    } finally {
      setIsScanningWifi(false);
    }
  };

  const handleToggleKnown = (dev: NearbyDevice) => {
    const exists = knownSet.has(dev.id);
    const next = exists ? knownIds.filter((id) => id !== dev.id) : [...knownIds, dev.id];
    setKnownIds(next);
    saveKnownNearbyIds(next);
    onNotice(exists ? `ยกเลิกปักหมุด ${dev.name}` : `ปักหมุด ${dev.name} เป็นอุปกรณ์คุ้นเคย`);
  };

  const handleClear = () => {
    if (!confirmClear) {
      setConfirmClear(true);
      return;
    }
    setConfirmClear(false);
    setDevices([]);
    saveNearbyDevices([]);
    onNotice('ล้างรายการอุปกรณ์รอบข้างแล้ว');
  };

  return (
    <div className="space-y-3">
      {/* Live RF Environment Bento */}
      <div className="grid grid-cols-2 gap-2.5">
        <div className="rounded-lg border border-[var(--v-border)] bg-[var(--v-surface-2)] p-3">
          <div className="flex items-center justify-between text-[11px] text-[var(--v-muted)]">
            <span className="flex items-center gap-1">
              <Radio className="h-3.5 w-3.5" />
              <span>Wi-Fi 2.4 GHz</span>
            </span>
            <span className={nearby24GhzAps >= 8 ? 'font-medium text-[var(--v-amber)]' : 'text-[var(--v-green)]'}>
              {nearby24GhzAps >= 8 ? 'หนาแน่น' : 'ปกติ'}
            </span>
          </div>
          <div className="mt-1.5 font-mono text-[20px] font-semibold leading-none tabular-nums text-[var(--v-fg)]">
            {nearby24GhzAps} <span className="font-sans text-[11px] font-normal text-[var(--v-muted)]">จุด</span>
          </div>
        </div>

        <div className="rounded-lg border border-[var(--v-border)] bg-[var(--v-surface-2)] p-3">
          <div className="flex items-center justify-between text-[11px] text-[var(--v-muted)]">
            <span className="flex items-center gap-1">
              <Wifi className="h-3.5 w-3.5" />
              <span>Wi-Fi 5 GHz</span>
            </span>
            <span className="text-[var(--v-green)]">แนะนำ</span>
          </div>
          <div className="mt-1.5 font-mono text-[20px] font-semibold leading-none tabular-nums text-[var(--v-fg)]">
            {nearby5GhzAps} <span className="font-sans text-[11px] font-normal text-[var(--v-muted)]">จุด</span>
          </div>
        </div>
      </div>

      {/* Action Buttons */}
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => void handleScanBluetooth()}
          disabled={isScanningBt}
          className="geist-btn-primary inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg px-3 text-[12px] font-semibold disabled:opacity-50"
        >
          <Bluetooth className={`h-3.5 w-3.5 ${isScanningBt ? 'animate-pulse' : ''}`} />
          <span>{isScanningBt ? 'กำลังสแกน...' : 'สแกน Bluetooth'}</span>
        </button>

        <button
          type="button"
          onClick={() => void handleScanWifi()}
          disabled={isScanningWifi}
          className="geist-btn-secondary inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg px-3 text-[12px] font-medium disabled:opacity-50"
        >
          <Radar className={`h-3.5 w-3.5 ${isScanningWifi ? 'animate-spin' : ''}`} />
          <span>{isScanningWifi ? 'กำลังสแกน...' : 'สแกน Wi-Fi รอบข้าง'}</span>
        </button>
      </div>

      {statusNote && (
        <div
          role="status"
          aria-live="polite"
          className="rounded-lg border border-[var(--v-border)] bg-[var(--v-surface-2)] px-3 py-2 text-[12px] leading-snug text-[var(--v-muted)]"
        >
          {statusNote}
        </div>
      )}

      {/* Filter & Clear Row */}
      <div className="flex items-center justify-between gap-2">
        <div
          role="tablist"
          aria-label="กรองประเภทอุปกรณ์รอบข้าง"
          className="inline-flex rounded-lg border border-[var(--v-border)] bg-[var(--v-surface-2)] p-0.5 text-[11px]"
        >
          {(['all', 'bluetooth', 'wifi'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              role="tab"
              aria-selected={filter === tab}
              onClick={() => setFilter(tab)}
              className={`min-h-[44px] rounded-md px-2.5 font-medium transition ${
                filter === tab
                  ? 'bg-[var(--v-surface)] text-[var(--v-fg)]'
                  : 'text-[var(--v-muted)]'
              }`}
            >
              {tab === 'all' ? `ทั้งหมด (${devices.length})` : tab === 'bluetooth' ? 'Bluetooth' : 'Wi-Fi'}
            </button>
          ))}
        </div>

        {devices.length > 0 && (
          <button
            type="button"
            onClick={handleClear}
            className={`inline-flex min-h-[44px] items-center gap-1 rounded-lg px-2.5 text-[12px] font-medium ${
              confirmClear
                ? 'border border-[var(--v-red)]/35 bg-[var(--v-red)]/10 text-[var(--v-red)]'
                : 'text-[var(--v-muted)]'
            }`}
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>{confirmClear ? 'ยืนยันล้าง?' : 'ล้าง'}</span>
          </button>
        )}
      </div>

      {/* Discovered Devices List */}
      {filtered.length > 0 ? (
        <div className="divide-y divide-[var(--v-border)] overflow-hidden rounded-xl border border-[var(--v-border)]">
          {filtered.map((dev) => {
            const isKnown = knownSet.has(dev.id);
            return (
              <div
                key={dev.id}
                className="flex items-center justify-between gap-2 bg-[var(--v-surface-2)] px-3 py-2.5"
              >
                <div className="flex min-w-0 flex-1 items-center gap-2.5">
                  {dev.kind === 'bluetooth' ? (
                    <Bluetooth className="h-4 w-4 shrink-0 text-[var(--v-blue)]" />
                  ) : (
                    <Wifi className="h-4 w-4 shrink-0 text-[var(--v-green)]" />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 text-[13px] font-medium leading-snug text-[var(--v-fg)]">
                      <span className="truncate">{dev.name}</span>
                      <span className="shrink-0 rounded border border-[var(--v-border)] bg-[var(--v-surface)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--v-muted)]">
                        {dev.kind === 'bluetooth' ? 'BLE' : dev.kind === 'wifi_5' ? '5G' : '2.4G'}
                      </span>
                    </div>
                    <div className="truncate font-mono text-[11px] text-[var(--v-muted)] tabular-nums">
                      {dev.detail}
                      {dev.rssiDbm != null ? ` · ${dev.rssiDbm} dBm` : ''} ·{' '}
                      {new Date(dev.seenAt).toLocaleTimeString('th-TH', {
                        hour: '2-digit',
                        minute: '2-digit'
                      })}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleToggleKnown(dev)}
                  className={`min-h-[44px] shrink-0 rounded-lg border px-3 text-[12px] font-medium ${
                    isKnown
                      ? 'border-[var(--v-green)]/35 bg-[var(--v-green)]/10 text-[var(--v-green)]'
                      : 'border-[var(--v-border-strong)] bg-[var(--v-surface)] text-[var(--v-fg)]'
                  }`}
                >
                  {isKnown ? 'คุ้นเคย' : 'ปักหมุด'}
                </button>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="rounded-xl border border-dashed border-[var(--v-border-strong)] bg-[var(--v-surface-2)] px-4 py-6 text-center text-[12px] leading-snug text-[var(--v-muted)]">
          {btSupported
            ? 'กด "สแกน Bluetooth" เพื่อค้นหาอุปกรณ์ไร้สายรอบตัว หรือ "สแกน Wi-Fi รอบข้าง" เพื่ออัปเดตสัญญาณย่าน 2.4G/5G'
            : 'เบราว์เซอร์นี้ไม่รองรับ Web Bluetooth — กด "สแกน Wi-Fi รอบข้าง" เพื่ออัปเดตสภาพแวดล้อม 2.4G/5G'}
        </div>
      )}
    </div>
  );
}
