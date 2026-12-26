import { ExternalLink, Laptop, QrCode, Radar, Search, Users } from 'lucide-react';
import { NearbyScannerPanel } from './NearbyScannerPanel';
import { getDeviceKey } from '../services/securityMonitor';
import type {
  ConnectedDevice,
  ConnectedDevicesResult,
  NetworkInterfaceInfo,
  WifiQrConfig
} from '../types/router';

export interface ClientsViewProps {
  clientTab: 'hotspot' | 'nearby';
  onChangeClientTab: (tab: 'hotspot' | 'nearby') => void;
  ap24: number;
  ap5: number;
  onRefreshRf: () => void;
  onNotice: (msg: string) => void;
  clientsReadable: boolean;
  scanResult: ConnectedDevicesResult | null;
  unknownCount: number;
  isScanning: boolean;
  onScanDevices: () => void;
  hotspotIface: NetworkInterfaceInfo | null;
  onOpenSettings: () => void;
  trustedKeySet: Set<string>;
  onToggleTrust: (dev: ConnectedDevice) => void;
  vaultLocked: boolean;
  qrConfig: WifiQrConfig;
  onOpenQr: () => void;
}

export function ClientsView({
  clientTab,
  onChangeClientTab,
  ap24,
  ap5,
  onRefreshRf,
  onNotice,
  clientsReadable,
  scanResult,
  unknownCount,
  isScanning,
  onScanDevices,
  hotspotIface,
  onOpenSettings,
  trustedKeySet,
  onToggleTrust,
  vaultLocked,
  qrConfig,
  onOpenQr
}: ClientsViewProps) {
  return (
        <main className="geist-view-enter flex flex-col gap-3">
          <div className="flex items-baseline justify-between px-1 pt-0.5">
            <h2 className="text-[22px] font-bold tracking-[-0.025em] text-[var(--v-fg)]">อุปกรณ์</h2>
            <span className="font-mono text-[12px] text-[var(--v-muted)]">
              {clientTab === 'hotspot' ? 'ในวง Hotspot' : 'Wi-Fi รอบข้าง'}
            </span>
          </div>

          <div
            role="tablist"
            aria-label="มุมมองอุปกรณ์"
            className="ios-segmented grid-cols-2 text-[13px]"
          >
            <button
              type="button"
              role="tab"
              aria-selected={clientTab === 'hotspot'}
              onClick={() => onChangeClientTab('hotspot')}
              className="ios-segmented-item flex min-h-[44px] items-center justify-center gap-1.5 font-medium"
            >
              <Users className="h-4 w-4" />
              <span>ในวง Hotspot</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={clientTab === 'nearby'}
              onClick={() => onChangeClientTab('nearby')}
              className="ios-segmented-item flex min-h-[44px] items-center justify-center gap-1.5 font-medium"
            >
              <Radar className="h-4 w-4" />
              <span>สแกนรอบข้าง</span>
            </button>
          </div>

          <section className="geist-card rounded-2xl p-4">

            {clientTab === 'nearby' ? (
              <NearbyScannerPanel
                nearby24GhzAps={ap24}
                nearby5GhzAps={ap5}
                onRefreshRf={onRefreshRf}
                onNotice={onNotice}
              />
            ) : (
              <>
            <div className="mb-3 flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <Users className="h-4 w-4 shrink-0 text-[var(--v-fg)]" />
                <h2 className="truncate text-[15px] font-semibold text-[var(--v-fg)]">
                  อุปกรณ์ที่เชื่อมต่อ ({clientsReadable && scanResult ? scanResult.devices.length : 'ตรวจไม่ได้'})
                </h2>
                {unknownCount > 0 && (
                  <span className="shrink-0 rounded-full border border-[var(--v-red)]/35 bg-[var(--v-red)]/10 px-2 py-0.5 text-[11px] font-semibold text-[var(--v-red)]">
                    แปลกปลอม {unknownCount}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={onScanDevices}
                disabled={isScanning}
                className="geist-btn-primary inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl px-3.5 text-[12px] font-semibold disabled:opacity-50"
              >
                <Search className={`h-3.5 w-3.5 ${isScanning ? 'animate-pulse' : ''}`} />
                <span>{isScanning ? 'กำลังสแกน...' : 'สแกนวง'}</span>
              </button>
            </div>

            <div className="mb-3 flex items-center justify-between rounded-xl border border-[var(--v-border)] bg-[var(--v-surface-2)] px-3 py-2 text-[12px]">
              <span className="truncate text-[var(--v-muted)]">
                เกตเวย์:{' '}
                <span className="font-mono font-medium text-[var(--v-fg)]">{hotspotIface?.ipv4 ?? '—'}</span>
                {hotspotIface ? <span className="font-mono text-[11px]"> ({hotspotIface.name})</span> : ''}
              </span>
              <button
                type="button"
                onClick={onOpenSettings}
                className="inline-flex min-h-[44px] shrink-0 items-center gap-1 px-1.5 font-medium text-[var(--v-blue)]"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span>ตั้งค่า Hotspot</span>
              </button>
            </div>

            {scanResult && scanResult.devices.length > 0 ? (
              <div className="divide-y divide-[var(--v-border)] overflow-hidden rounded-xl border border-[var(--v-border)]">
                {scanResult.devices.map((dev) => {
                  const isTrusted = trustedKeySet.has(getDeviceKey(dev));
                  return (
                    <div
                      key={dev.ip}
                      className={`flex items-center justify-between gap-2 px-3 py-3 ${
                        isTrusted ? 'bg-[var(--v-surface-2)]' : 'bg-[var(--v-red)]/10'
                      }`}
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-2.5">
                        <Laptop
                          className={`h-4 w-4 shrink-0 ${
                            isTrusted ? 'text-[var(--v-muted)]' : 'text-[var(--v-red)]'
                          }`}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 text-[13px] font-medium leading-snug">
                            <span className="truncate">{dev.hostname ?? dev.ip}</span>
                            {!isTrusted && (
                              <span className="shrink-0 rounded-full bg-[var(--v-red)] px-2 py-0.5 text-[11px] font-semibold leading-none text-white">
                                แปลกปลอม
                              </span>
                            )}
                          </div>
                          <div className="truncate font-mono text-[11px] text-[var(--v-muted)] tabular-nums">
                            {dev.ip} · {dev.deviceHint} · {dev.rttMs}ms
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onToggleTrust(dev)}
                        className={`min-h-[44px] shrink-0 rounded-lg border px-3 text-[12px] font-medium ${
                          isTrusted
                            ? 'border-[var(--v-green)]/35 bg-[var(--v-green)]/10 text-[var(--v-green)]'
                            : 'border-[var(--v-border-strong)] bg-[var(--v-surface)] text-[var(--v-fg)]'
                        }`}
                      >
                        {isTrusted ? 'เชื่อถือแล้ว' : 'เชื่อถือ'}
                      </button>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-[var(--v-border-strong)] bg-[var(--v-surface-2)] px-4 py-6 text-center text-[13px] leading-snug text-[var(--v-muted)]">
                {scanResult?.note ?? 'กด "สแกนวง" เพื่อตรวจหาเครื่องที่เกาะและตรวจจับอุปกรณ์แปลกปลอม'}
              </div>
            )}
              </>
            )}
          </section>

          {/* Quick Share Wi-Fi QR Vault Card */}
          <section className="geist-card flex items-center justify-between gap-3 rounded-xl p-4">
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--v-border)] bg-[var(--v-surface-2)] text-[var(--v-fg)]">
                <QrCode className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <div className="text-[14px] font-semibold leading-snug text-[var(--v-fg)]">
                  แชร์รหัสผ่าน Wi-Fi QR Vault
                </div>
                <div className="truncate text-[12px] text-[var(--v-muted)]">
                  {vaultLocked ? 'ล็อกด้วย PIN (AES-256-GCM)' : qrConfig.ssid ? `SSID: ${qrConfig.ssid}` : 'ยังไม่ได้ตั้งค่า QR Wi-Fi'}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={onOpenQr}
              className="geist-btn-secondary min-h-[44px] shrink-0 rounded-xl px-3.5 text-[12px] font-medium"
            >
              เปิด QR
            </button>
          </section>
        </main>
  );
}
