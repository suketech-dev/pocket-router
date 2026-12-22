import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowDown,
  ArrowUp,
  BatteryCharging,
  ExternalLink,
  Network,
  Power,
  QrCode,
  RefreshCw,
  Router,
  ShieldAlert,
  Signal,
  Users
} from 'lucide-react';
import { PocketRouter, isNativeAndroid } from './plugins/pocketRouter';
import { probeInternetHealth } from './services/internetProbe';
import { LatencySparkline } from './components/LatencySparkline';
import { WifiQrModal } from './components/WifiQrModal';
import type {
  PermissionStatusResult,
  ProbeResult,
  RouterSnapshot,
  WifiQrConfig
} from './types/router';

const POLL_MS = 2500;
const PROBE_EVERY_TICKS = 2; // probe HTTP every 5s
const MAX_PING_POINTS = 18;
const QR_STORAGE_KEY = 'pocket_router_wifi_qr_v1';

const DEFAULT_QR: WifiQrConfig = {
  ssid: '',
  password: '',
  encryption: 'WPA'
};

function loadQrConfig(): WifiQrConfig {
  try {
    const raw = localStorage.getItem(QR_STORAGE_KEY);
    if (!raw) return DEFAULT_QR;
    const parsed = JSON.parse(raw) as Partial<WifiQrConfig>;
    return {
      ssid: typeof parsed.ssid === 'string' ? parsed.ssid : '',
      password: typeof parsed.password === 'string' ? parsed.password : '',
      encryption: parsed.encryption === 'nopass' ? 'nopass' : 'WPA'
    };
  } catch {
    return DEFAULT_QR;
  }
}

function formatRate(bytesPerSec: number): string {
  if (!Number.isFinite(bytesPerSec) || bytesPerSec <= 0) return '0 B/s';
  if (bytesPerSec >= 1_048_576) return `${(bytesPerSec / 1_048_576).toFixed(2)} MB/s`;
  if (bytesPerSec >= 1024) return `${(bytesPerSec / 1024).toFixed(1)} KB/s`;
  return `${Math.round(bytesPerSec)} B/s`;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
  if (bytes >= 1_073_741_824) return `${(bytes / 1_073_741_824).toFixed(2)} GB`;
  return `${(bytes / 1_048_576).toFixed(1)} MB`;
}

function formatUptime(startedAt: number | null, now: number): string {
  if (!startedAt) return '00:00:00';
  const totalSec = Math.max(0, Math.floor((now - startedAt) / 1000));
  const h = Math.floor(totalSec / 3600).toString().padStart(2, '0');
  const m = Math.floor((totalSec % 3600) / 60).toString().padStart(2, '0');
  const s = (totalSec % 60).toString().padStart(2, '0');
  return `${h}:${m}:${s}`;
}

export default function App() {
  const [snapshot, setSnapshot] = useState<RouterSnapshot | null>(null);
  const [permissions, setPermissions] = useState<PermissionStatusResult | null>(null);
  const [probe, setProbe] = useState<ProbeResult>({
    status: 'checking',
    latencyMs: null,
    checkedAt: Date.now()
  });
  const [pingHistory, setPingHistory] = useState<Array<number | null>>([]);
  const [rxRate, setRxRate] = useState(0);
  const [txRate, setTxRate] = useState(0);
  const [sessionBase, setSessionBase] = useState<{ rx: number; tx: number } | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isToggling, setIsToggling] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  const [qrConfig, setQrConfig] = useState<WifiQrConfig>(loadQrConfig);
  const [nowTick, setNowTick] = useState(Date.now());
  const [notice, setNotice] = useState<string | null>(null);

  const prevSampleRef = useRef<{ rx: number; tx: number; ts: number } | null>(null);
  const tickRef = useRef(0);
  const inFlightRef = useRef(false);

  const showNotice = useCallback((msg: string) => {
    setNotice(msg);
    window.setTimeout(() => {
      setNotice((prev) => (prev === msg ? null : prev));
    }, 3500);
  }, []);

  const refresh = useCallback(async (forceProbe = false) => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setIsRefreshing(true);

    const shouldProbe = forceProbe || tickRef.current % PROBE_EVERY_TICKS === 0;
    tickRef.current += 1;

    try {
      const [snapRes, probeRes] = await Promise.allSettled([
        PocketRouter.getRouterSnapshot(),
        shouldProbe ? probeInternetHealth() : Promise.resolve(null)
      ]);

      if (snapRes.status === 'fulfilled') {
        const snap = snapRes.value;
        setSnapshot(snap);
        setNowTick(Date.now());

        setSessionBase((prev) => prev ?? { rx: snap.totalRxBytes, tx: snap.totalTxBytes });

        const prev = prevSampleRef.current;
        if (prev && snap.timestamp > prev.ts) {
          const dtSec = (snap.timestamp - prev.ts) / 1000;
          const dRx = Math.max(0, snap.totalRxBytes - prev.rx);
          const dTx = Math.max(0, snap.totalTxBytes - prev.tx);
          setRxRate(dRx / dtSec);
          setTxRate(dTx / dtSec);
        }
        prevSampleRef.current = { rx: snap.totalRxBytes, tx: snap.totalTxBytes, ts: snap.timestamp };
      } else {
        showNotice('Native Plugin error: ' + String(snapRes.reason?.message ?? snapRes.reason));
      }

      if (probeRes.status === 'fulfilled' && probeRes.value !== null) {
        setProbe(probeRes.value);
        setPingHistory((prev) => [...prev.slice(-(MAX_PING_POINTS - 1)), probeRes.value!.latencyMs]);
      }
    } finally {
      setIsRefreshing(false);
      inFlightRef.current = false;
    }
  }, [showNotice]);

  useEffect(() => {
    const init = async () => {
      try {
        const perm = await PocketRouter.checkPermissions();
        setPermissions(perm);
      } catch {
        setPermissions(null);
      }
      await refresh(true);
    };
    void init();

    const poll = window.setInterval(() => {
      if (!document.hidden) void refresh(false);
    }, POLL_MS);

    const clock = window.setInterval(() => setNowTick(Date.now()), 1000);

    return () => {
      window.clearInterval(poll);
      window.clearInterval(clock);
    };
  }, [refresh]);

  const handleToggleKeepAlive = async () => {
    if (isToggling) return;
    setIsToggling(true);
    try {
      const next = !(snapshot?.keepAliveActive ?? false);
      await PocketRouter.setKeepAlive({ enabled: next });
      if (next && snapshot) {
        setSessionBase({ rx: snapshot.totalRxBytes, tx: snapshot.totalTxBytes });
      }
      showNotice(next ? 'เปิดโหมด Always-On Router แล้ว' : 'ปิดโหมด Always-On แล้ว');
      await refresh(false);
    } catch {
      showNotice('ไม่สามารถสลับสถานะ Keep-Alive Service ได้');
    } finally {
      setIsToggling(false);
    }
  };

  const handleRequestPermissions = async () => {
    try {
      const updated = await PocketRouter.requestPermissions();
      setPermissions(updated);
      await refresh(true);
    } catch {
      showNotice('ขอสิทธิ์ไม่สำเร็จ');
    }
  };

  const handleOpenSettings = async () => {
    try {
      const res = await PocketRouter.openHotspotSettings();
      if (!res.opened) {
        showNotice('เปิดหน้าตั้งค่า Hotspot ได้เมื่อติดตั้ง APK บน Android');
      }
    } catch {
      showNotice('เปิดหน้าตั้งค่า Hotspot ไม่สำเร็จ');
    }
  };

  const handleSaveQr = (next: WifiQrConfig) => {
    setQrConfig(next);
    try {
      localStorage.setItem(QR_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
  };

  const missingPermission =
    isNativeAndroid() &&
    permissions &&
    (permissions.phoneState !== 'granted' || permissions.location !== 'granted');

  const hotspotIface = useMemo(() => {
    if (!snapshot?.interfaces.length) return null;
    return snapshot.interfaces.find((i) => i.isHotspotLike) ?? snapshot.interfaces[0];
  }, [snapshot]);

  const sessionTotalBytes = useMemo(() => {
    if (!snapshot || !sessionBase) return 0;
    const rx = Math.max(0, snapshot.totalRxBytes - sessionBase.rx);
    const tx = Math.max(0, snapshot.totalTxBytes - sessionBase.tx);
    return rx + tx;
  }, [snapshot, sessionBase]);

  const probeBadge = useMemo(() => {
    if (probe.status === 'online') {
      return { text: 'ออนไลน์', cls: 'bg-[#34C759]/14 text-[#248A3D] dark:text-[#30D158]', dot: 'bg-[#34C759]' };
    }
    if (probe.status === 'high_latency') {
      return { text: 'หน่วงสูง', cls: 'bg-[#FF9500]/14 text-[#B25000] dark:text-[#FF9F0A]', dot: 'bg-[#FF9500]' };
    }
    if (probe.status === 'offline') {
      return { text: 'เน็ตหลุด', cls: 'bg-[#FF3B30]/14 text-[#D70015] dark:text-[#FF453A]', dot: 'bg-[#FF3B30]' };
    }
    return { text: 'กำลังเช็ก', cls: 'bg-[#007AFF]/14 text-[#007AFF] dark:text-[#0A84FF]', dot: 'bg-[#007AFF] animate-pulse' };
  }, [probe.status]);

  const active = snapshot?.keepAliveActive ?? false;

  return (
    <div className="safe-area-shell mx-auto flex min-h-full max-w-md flex-col gap-3">
      {/* Header */}
      <header className="flex items-center justify-between pt-0.5">
        <div className="flex items-center gap-2.5">
          <div
            className={`flex h-9 w-9 items-center justify-center rounded-2xl transition ${
              active ? 'bg-[#34C759] text-white' : 'bg-[#007AFF]/14 text-[#007AFF]'
            }`}
          >
            <Router className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-[20px] font-semibold leading-tight tracking-tight">Pocket Router</h1>
            <p className="text-[11px] text-[var(--hig-secondary)]">
              {isNativeAndroid() ? 'Android Always-On Monitor' : 'Web Preview Mode'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setQrOpen(true)}
            aria-label="แชร์ Wi-Fi QR Code"
            className="hig-card flex h-9 w-9 items-center justify-center rounded-full text-[var(--hig-blue)] active:scale-95"
          >
            <QrCode className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => void refresh(true)}
            disabled={isRefreshing}
            aria-label="รีเฟรช"
            className="hig-card flex h-9 w-9 items-center justify-center rounded-full text-[var(--hig-blue)] active:scale-95 disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${isRefreshing ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </header>

      {/* Permission Banner */}
      {missingPermission && (
        <button
          type="button"
          onClick={() => void handleRequestPermissions()}
          className="flex items-center gap-2.5 rounded-2xl bg-[#FF9500]/14 px-3.5 py-2.5 text-left text-[12px] text-[#B25000] active:scale-[0.99] dark:text-[#FF9F0A]"
        >
          <ShieldAlert className="h-4 w-4 shrink-0" />
          <span className="flex-1 leading-snug">
            อนุญาตสิทธิ์โทรศัพท์/ตำแหน่ง/แจ้งเตือน เพื่ออ่าน 5G dBm และคงโหมด Always-On
          </span>
          <span className="font-semibold">อนุญาต</span>
        </button>
      )}

      {/* Card 1: Always-On Engine & Live Traffic */}
      <section className="hig-card rounded-[22px] p-4 shadow-sm">
        <div className="mb-3 flex items-center justify-between">
          <div>
            <div className="text-[12px] font-medium text-[var(--hig-secondary)]">โหมด Always-On Router</div>
            <div className="mt-0.5 text-[22px] font-semibold tracking-tight tabular-nums">
              {active ? formatUptime(snapshot?.keepAliveStartedAt ?? null, nowTick) : 'Standby'}
            </div>
          </div>

          <button
            type="button"
            onClick={() => void handleToggleKeepAlive()}
            disabled={isToggling}
            className={`flex items-center gap-1.5 rounded-full px-4 py-2 text-[13px] font-semibold text-white transition active:scale-95 disabled:opacity-60 ${
              active ? 'bg-[#34C759]' : 'bg-[#007AFF]'
            }`}
          >
            <Power className="h-4 w-4" />
            <span>{active ? 'ทำงานอยู่' : 'เปิดโหมด'}</span>
          </button>
        </div>

        <div className="grid grid-cols-3 gap-2">
          <div className="rounded-xl bg-black/[0.03] px-2.5 py-2 dark:bg-white/[0.05]">
            <div className="flex items-center gap-1 text-[10px] text-[var(--hig-secondary)]">
              <ArrowDown className="h-3 w-3 text-[#34C759]" />
              <span>Download</span>
            </div>
            <div className="mt-0.5 text-[13px] font-semibold tabular-nums">{formatRate(rxRate)}</div>
          </div>

          <div className="rounded-xl bg-black/[0.03] px-2.5 py-2 dark:bg-white/[0.05]">
            <div className="flex items-center gap-1 text-[10px] text-[var(--hig-secondary)]">
              <ArrowUp className="h-3 w-3 text-[#007AFF]" />
              <span>Upload</span>
            </div>
            <div className="mt-0.5 text-[13px] font-semibold tabular-nums">{formatRate(txRate)}</div>
          </div>

          <div className="rounded-xl bg-black/[0.03] px-2.5 py-2 dark:bg-white/[0.05]">
            <div className="text-[10px] text-[var(--hig-secondary)]">ใช้ไปรอบนี้</div>
            <div className="mt-0.5 text-[13px] font-semibold tabular-nums">
              {formatBytes(sessionTotalBytes)}
            </div>
          </div>
        </div>
      </section>

      {/* Card 2: Gateway / IP / Clients / Signal */}
      <section className="hig-card rounded-[22px] p-4 shadow-sm">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2 text-[13px] font-medium text-[var(--hig-secondary)]">
            <Network className="h-4 w-4 text-[var(--hig-blue)]" />
            <span>Gateway & สัญญาณเครือข่าย</span>
          </div>
          {snapshot?.batteryPercent !== null && snapshot?.batteryPercent !== undefined && (
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--hig-secondary)] tabular-nums">
              <BatteryCharging className={`h-3.5 w-3.5 ${snapshot.isCharging ? 'text-[#34C759]' : ''}`} />
              {snapshot.batteryPercent}%
            </span>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-xl bg-black/[0.03] px-3 py-2 dark:bg-white/[0.05]">
            <div className="text-[11px] text-[var(--hig-secondary)]">Router / Device IP</div>
            <div className="mt-0.5 truncate text-[14px] font-semibold tabular-nums">
              {hotspotIface?.ipv4 ?? '—'}
            </div>
            <div className="text-[10px] text-[var(--hig-secondary)]">
              {hotspotIface ? `${hotspotIface.name}${hotspotIface.isHotspotLike ? ' (AP)' : ''}` : 'ไม่มีอินเทอร์เฟซ'}
            </div>
          </div>

          <div className="rounded-xl bg-black/[0.03] px-3 py-2 dark:bg-white/[0.05]">
            <div className="flex items-center gap-1 text-[11px] text-[var(--hig-secondary)]">
              <Users className="h-3 w-3" />
              <span>อุปกรณ์ที่เกาะ</span>
            </div>
            <div className="mt-0.5 text-[14px] font-semibold tabular-nums">
              {snapshot?.clientListRestricted ? 'จำกัดโดย OS' : `${snapshot?.detectedClients ?? 0} เครื่อง`}
            </div>
            <div className="text-[10px] text-[var(--hig-secondary)]">
              {snapshot?.clientListRestricted ? 'Android 10+ บล็อก ARP' : 'ตรวจพบใน ARP'}
            </div>
          </div>

          <div className="col-span-2 flex items-center justify-between rounded-xl bg-black/[0.03] px-3 py-2 dark:bg-white/[0.05]">
            <div className="flex items-center gap-2">
              <Signal className="h-4 w-4 text-[var(--hig-blue)]" />
              <div>
                <div className="text-[13px] font-semibold">{snapshot?.networkType ?? 'กำลังอ่าน...'}</div>
                <div className="text-[10px] text-[var(--hig-secondary)]">
                  {snapshot?.carrierName ?? 'ไม่ระบุเครือข่าย'}
                </div>
              </div>
            </div>
            <div className="text-right">
              <div className="text-[14px] font-semibold tabular-nums">
                {snapshot?.dbm !== null && snapshot?.dbm !== undefined ? `${snapshot.dbm} dBm` : '-- dBm'}
              </div>
              <div className="mt-0.5 flex justify-end gap-0.5">
                {[1, 2, 3, 4].map((bar) => (
                  <span
                    key={bar}
                    className={`w-1 rounded-full ${
                      bar === 1 ? 'h-1.5' : bar === 2 ? 'h-2.5' : bar === 3 ? 'h-3.5' : 'h-4'
                    } ${(snapshot?.level ?? 0) >= bar ? 'bg-[#34C759]' : 'bg-black/10 dark:bg-white/15'}`}
                  />
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Card 3: Internet Watchdog & Ping */}
      <section className="hig-card rounded-[22px] p-4 shadow-sm">
        <div className="mb-2 flex items-center justify-between">
          <div className="flex items-center gap-2 text-[13px] font-medium text-[var(--hig-secondary)]">
            <Activity className="h-4 w-4 text-[var(--hig-blue)]" />
            <span>Internet Watchdog</span>
          </div>
          <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${probeBadge.cls}`}>
            <span className={`h-1.5 w-1.5 rounded-full ${probeBadge.dot}`} />
            {probeBadge.text}
          </span>
        </div>

        <div className="mb-2 flex items-baseline justify-between">
          <div>
            <span className="text-[28px] font-semibold leading-none tabular-nums">
              {probe.latencyMs ?? '--'}
            </span>
            <span className="ml-1 text-[12px] text-[var(--hig-secondary)]">ms</span>
          </div>
          <button
            type="button"
            onClick={() => void handleOpenSettings()}
            className="inline-flex items-center gap-1 rounded-full bg-black/[0.06] px-3 py-1 text-[11px] font-medium text-[var(--hig-blue)] active:scale-95 dark:bg-white/[0.1]"
          >
            <ExternalLink className="h-3 w-3" />
            <span>หน้าตั้งค่า Hotspot</span>
          </button>
        </div>

        <LatencySparkline values={pingHistory} />
      </section>

      {/* Notice / Footer */}
      <footer className="mt-auto pt-1 text-center text-[11px] text-[var(--hig-secondary)]">
        {notice ? (
          <span className="inline-block rounded-full bg-black/80 px-3 py-1 text-white dark:bg-white/90 dark:text-black">
            {notice}
          </span>
        ) : (
          <span>
            อัปเดตล่าสุด{' '}
            {new Date(snapshot?.timestamp ?? probe.checkedAt).toLocaleTimeString('th-TH', {
              hour: '2-digit',
              minute: '2-digit',
              second: '2-digit'
            })}
          </span>
        )}
      </footer>

      <WifiQrModal
        open={qrOpen}
        onClose={() => setQrOpen(false)}
        config={qrConfig}
        onSave={handleSaveQr}
      />
    </div>
  );
}
