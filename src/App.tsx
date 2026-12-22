import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  BatteryCharging,
  Bell,
  BellOff,
  CheckCircle2,
  ExternalLink,
  Laptop,
  Power,
  QrCode,
  Radio,
  RefreshCw,
  RotateCcw,
  Router,
  Search,
  ShieldAlert,
  Users
} from 'lucide-react';
import { PocketRouter, isLiveOtaOrigin, isNativeAndroid } from './plugins/pocketRouter';
import { probeInternetHealth } from './services/internetProbe';
import { triggerWatchdogAlert } from './services/alertChime';
import { LatencySparkline } from './components/LatencySparkline';
import { WifiQrModal } from './components/WifiQrModal';
import { SpeedTestCard } from './components/SpeedTestCard';
import type {
  ConnectedDevicesResult,
  PermissionStatusResult,
  ProbeResult,
  RouterSnapshot,
  WifiQrConfig
} from './types/router';

const APP_VERSION = 'v2.2';
const POLL_MS = 2500;
const PROBE_EVERY_TICKS = 2;
const MAX_PING_POINTS = 18;
const QR_STORAGE_KEY = 'pocket_router_wifi_qr_v1';
const CAP_OPTIONS_MB = [0, 1024, 2048, 5120] as const; // Off, 1GB, 2GB, 5GB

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
  const [dataCapMb, setDataCapMb] = useState<number>(0);
  const [alertEnabled, setAlertEnabled] = useState(false);
  const [scanResult, setScanResult] = useState<ConnectedDevicesResult | null>(null);
  const [isScanning, setIsScanning] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isToggling, setIsToggling] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  const [qrConfig, setQrConfig] = useState<WifiQrConfig>(loadQrConfig);
  const [nowTick, setNowTick] = useState(Date.now());
  const [notice, setNotice] = useState<string | null>(null);

  const prevSampleRef = useRef<{ rx: number; tx: number; ts: number } | null>(null);
  const lastAlertAtRef = useRef(0);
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
        const p = probeRes.value;
        setProbe(p);
        setPingHistory((prev) => [...prev.slice(-(MAX_PING_POINTS - 1)), p.latencyMs]);

        if (alertEnabled && (p.status === 'offline' || p.status === 'high_latency')) {
          const now = Date.now();
          if (now - lastAlertAtRef.current > 15_000) {
            lastAlertAtRef.current = now;
            triggerWatchdogAlert(p.status);
          }
        }
      }
    } finally {
      setIsRefreshing(false);
      inFlightRef.current = false;
    }
  }, [alertEnabled, showNotice]);

  const handleScanDevices = useCallback(async () => {
    if (isScanning) return;
    setIsScanning(true);
    try {
      const res = await PocketRouter.scanConnectedDevices();
      setScanResult(res);
      if (res.devices.length > 0) {
        showNotice(`พบอุปกรณ์เชื่อมต่อ ${res.devices.length} เครื่อง`);
      } else if (res.note) {
        showNotice(res.note);
      }
    } catch {
      showNotice('สแกนอุปกรณ์ในวง Hotspot ไม่สำเร็จ');
    } finally {
      setIsScanning(false);
    }
  }, [isScanning, showNotice]);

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

  const handleResetSession = () => {
    if (!snapshot) return;
    setSessionBase({ rx: snapshot.totalRxBytes, tx: snapshot.totalTxBytes });
    showNotice('รีเซ็ตยอดใช้ข้อมูลรอบนี้แล้ว');
  };

  const handleCycleCap = () => {
    const idx = CAP_OPTIONS_MB.indexOf(dataCapMb as (typeof CAP_OPTIONS_MB)[number]);
    const next = CAP_OPTIONS_MB[(idx + 1) % CAP_OPTIONS_MB.length];
    setDataCapMb(next);
    showNotice(next === 0 ? 'ปิดการเตือนโควต้าข้อมูล' : `ตั้งเตือนโควต้าที่ ${next / 1024} GB`);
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

  const handleClearQr = () => {
    setQrConfig(DEFAULT_QR);
    try {
      localStorage.removeItem(QR_STORAGE_KEY);
    } catch {
      // ignore
    }
    showNotice('ล้างข้อมูล Wi-Fi QR แล้ว');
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
    return Math.max(0, snapshot.totalRxBytes - sessionBase.rx) +
      Math.max(0, snapshot.totalTxBytes - sessionBase.tx);
  }, [snapshot, sessionBase]);

  const capProgressPct =
    dataCapMb > 0 ? Math.min(100, Math.round((sessionTotalBytes / (dataCapMb * 1_048_576)) * 100)) : 0;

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
  const diag = snapshot?.bandDiagnosis;
  const otaActive = isLiveOtaOrigin();
  const speedLabel =
    diag?.cellularBand
      ? `${snapshot?.networkType ?? '5G'} ${diag.cellularBand.split(' ')[0]}`
      : snapshot?.networkType ?? 'Network';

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
              {APP_VERSION} • {otaActive ? 'Instant OTA' : isNativeAndroid() ? 'Local Bundle' : 'Web Preview'}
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
            อนุญาตสิทธิ์โทรศัพท์และตำแหน่งเพื่อล็อกอ่านเฉพาะซิม Data (SIM 1/2) และย่าน 5G/4G
          </span>
          <span className="font-semibold">อนุญาต</span>
        </button>
      )}

      {/* Card 1: Always-On Engine & Live Traffic */}
      <section className="hig-card rounded-[22px] p-4 shadow-sm">
        <div className="mb-3 flex items-center justify-between">
          <div>
            <div className="flex items-center gap-2 text-[12px] font-medium text-[var(--hig-secondary)]">
              <span>โหมด Always-On Router</span>
              {snapshot?.batteryPercent !== null && snapshot?.batteryPercent !== undefined && (
                <span className="inline-flex items-center gap-0.5 text-[11px] tabular-nums">
                  <BatteryCharging className={`h-3 w-3 ${snapshot.isCharging ? 'text-[#34C759]' : ''}`} />
                  {snapshot.batteryPercent}%
                </span>
              )}
            </div>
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
            <div className="flex items-center justify-between text-[10px] text-[var(--hig-secondary)]">
              <span>ใช้ไปรอบนี้</span>
              <button
                type="button"
                onClick={handleResetSession}
                aria-label="รีเซ็ตยอดใช้ข้อมูล"
                className="text-[var(--hig-blue)]"
              >
                <RotateCcw className="h-3 w-3" />
              </button>
            </div>
            <div className="mt-0.5 text-[13px] font-semibold tabular-nums">
              {formatBytes(sessionTotalBytes)}
            </div>
          </div>
        </div>

        {/* Optional Data Cap Bar */}
        <div className="mt-2.5 flex items-center justify-between text-[11px] text-[var(--hig-secondary)]">
          <button type="button" onClick={handleCycleCap} className="font-medium text-[var(--hig-blue)]">
            {dataCapMb > 0 ? `โควต้าเตือน: ${dataCapMb / 1024} GB (${capProgressPct}%)` : '+ ตั้งโควต้าเตือนข้อมูล'}
          </button>
          {dataCapMb > 0 && capProgressPct >= 80 && (
            <span className="font-semibold text-[#FF3B30]">ใกล้เต็มโควต้า!</span>
          )}
        </div>
        {dataCapMb > 0 && (
          <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-black/[0.08] dark:bg-white/[0.12]">
            <div
              className={`h-full rounded-full transition-all ${
                capProgressPct >= 90 ? 'bg-[#FF3B30]' : capProgressPct >= 70 ? 'bg-[#FF9500]' : 'bg-[#34C759]'
              }`}
              style={{ width: `${capProgressPct}%` }}
            />
          </div>
        )}
      </section>

      {/* Card 2: Band & Slowness Diagnosis (Locked to Active Data SIM) */}
      <section className="hig-card rounded-[22px] p-4 shadow-sm">
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-[13px] font-medium text-[var(--hig-secondary)]">
            <Radio className="h-4 w-4 text-[var(--hig-blue)]" />
            <span>ย่านสัญญาณ & ความช้า</span>
          </div>
          <span className="truncate rounded-full bg-[#007AFF]/12 px-2.5 py-0.5 text-[11px] font-semibold text-[#007AFF] dark:text-[#0A84FF]">
            {snapshot?.dataSimLabel ?? snapshot?.carrierName ?? snapshot?.networkType ?? '—'}
          </span>
        </div>

        <div
          className={`mb-2.5 flex items-start gap-2 rounded-2xl px-3 py-2.5 text-[12px] ${
            diag?.isSlowRisk
              ? 'bg-[#FF9500]/14 text-[#B25000] dark:text-[#FF9F0A]'
              : 'bg-[#34C759]/14 text-[#248A3D] dark:text-[#30D158]'
          }`}
        >
          {diag?.isSlowRisk ? (
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          ) : (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          )}
          <div>
            <div className="font-semibold">{diag?.verdict ?? 'กำลังวิเคราะห์ย่านสัญญาณ...'}</div>
            {diag?.recommendation && (
              <div className="mt-0.5 text-[11px] opacity-90">{diag.recommendation}</div>
            )}
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2">
          <div className="rounded-xl bg-black/[0.03] px-2.5 py-2 dark:bg-white/[0.05]">
            <div className="text-[10px] text-[var(--hig-secondary)]">ย่านซิมเน็ต</div>
            <div className="mt-0.5 truncate text-[12px] font-semibold">
              {diag?.cellularBand ?? snapshot?.networkType ?? '—'}
            </div>
            <div className="text-[10px] text-[var(--hig-secondary)] tabular-nums">
              {snapshot?.dbm != null ? `${snapshot.dbm} dBm` : '-- dBm'}
            </div>
          </div>

          <div className="rounded-xl bg-black/[0.03] px-2.5 py-2 dark:bg-white/[0.05]">
            <div className="text-[10px] text-[var(--hig-secondary)]">ความใส (SINR)</div>
            <div className="mt-0.5 text-[12px] font-semibold tabular-nums">
              {diag?.sinrDb != null ? `${diag.sinrDb} dB` : '—'}
            </div>
            <div className="text-[10px] text-[var(--hig-secondary)] tabular-nums">
              RSRQ {diag?.rsrqDb != null ? `${diag.rsrqDb}` : '—'}
            </div>
          </div>

          <div className="rounded-xl bg-black/[0.03] px-2.5 py-2 dark:bg-white/[0.05]">
            <div className="text-[10px] text-[var(--hig-secondary)]">Wi-Fi รอบข้าง</div>
            <div className="mt-0.5 text-[12px] font-semibold tabular-nums">
              2.4G: {diag?.nearby24GhzAps ?? 0}
            </div>
            <div className="text-[10px] text-[var(--hig-secondary)] tabular-nums">
              5G: {diag?.nearby5GhzAps ?? 0} AP
            </div>
          </div>
        </div>
      </section>

      {/* Card 3: Connected Devices Scanner */}
      <section className="hig-card rounded-[22px] p-4 shadow-sm">
        <div className="mb-2.5 flex items-center justify-between">
          <div className="flex items-center gap-2 text-[13px] font-medium text-[var(--hig-secondary)]">
            <Users className="h-4 w-4 text-[var(--hig-blue)]" />
            <span>เครื่องที่เชื่อมต่อ ({scanResult ? scanResult.devices.length : '—'})</span>
          </div>
          <button
            type="button"
            onClick={() => void handleScanDevices()}
            disabled={isScanning}
            className="inline-flex items-center gap-1 rounded-full bg-[#007AFF] px-3 py-1 text-[11px] font-semibold text-white active:scale-95 disabled:opacity-60"
          >
            <Search className={`h-3 w-3 ${isScanning ? 'animate-pulse' : ''}`} />
            <span>{isScanning ? 'กำลังสแกน...' : 'สแกนวง Hotspot'}</span>
          </button>
        </div>

        <div className="mb-2 flex items-center justify-between text-[11px] text-[var(--hig-secondary)]">
          <span>
            Gateway: <strong className="font-medium text-[var(--hig-label)]">{hotspotIface?.ipv4 ?? '—'}</strong>
            {hotspotIface ? ` (${hotspotIface.name})` : ''}
          </span>
          <button
            type="button"
            onClick={() => void handleOpenSettings()}
            className="inline-flex items-center gap-1 font-medium text-[var(--hig-blue)]"
          >
            <ExternalLink className="h-3 w-3" />
            <span>ตั้งค่า Hotspot</span>
          </button>
        </div>

        {scanResult && scanResult.devices.length > 0 ? (
          <div className="space-y-1.5">
            {scanResult.devices.map((dev) => (
              <div
                key={dev.ip}
                className="flex items-center justify-between rounded-xl bg-black/[0.03] px-3 py-2 dark:bg-white/[0.05]"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <Laptop className="h-4 w-4 shrink-0 text-[var(--hig-blue)]" />
                  <div className="min-w-0">
                    <div className="truncate text-[13px] font-semibold tabular-nums">
                      {dev.hostname ?? dev.ip}
                    </div>
                    <div className="truncate text-[10px] text-[var(--hig-secondary)] tabular-nums">
                      {dev.ip} • {dev.deviceHint}
                      {dev.mac ? ` • ${dev.mac}` : ''}
                    </div>
                  </div>
                </div>
                <span className="ml-2 shrink-0 rounded-full bg-[#34C759]/14 px-2 py-0.5 text-[10px] font-semibold text-[#248A3D] tabular-nums dark:text-[#30D158]">
                  {dev.rttMs} ms
                </span>
              </div>
            ))}
          </div>
        ) : (
          <div className="rounded-xl bg-black/[0.03] px-3 py-2.5 text-center text-[11px] text-[var(--hig-secondary)] dark:bg-white/[0.05]">
            {scanResult?.note ?? 'กด "สแกนวง Hotspot" เพื่อค้นหา IP และชื่อเครื่องที่เกาะอยู่'}
          </div>
        )}
      </section>

      {/* Card 4: Quick Speed & Jitter Test */}
      <SpeedTestCard networkLabel={speedLabel} />

      {/* Card 5: Internet Watchdog & Ping */}
      <section className="hig-card rounded-[22px] p-4 shadow-sm">
        <div className="mb-2 flex items-center justify-between">
          <div className="flex items-center gap-2 text-[13px] font-medium text-[var(--hig-secondary)]">
            <Activity className="h-4 w-4 text-[var(--hig-blue)]" />
            <span>Internet Watchdog</span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                const next = !alertEnabled;
                setAlertEnabled(next);
                showNotice(next ? 'เปิดเสียง/สั่นเตือนเมื่อเน็ตหลุดหรือหน่วง' : 'ปิดการแจ้งเตือนแล้ว');
              }}
              aria-label="สลับเสียงเตือน Watchdog"
              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                alertEnabled
                  ? 'bg-[#FF9500]/16 text-[#B25000] dark:text-[#FF9F0A]'
                  : 'bg-black/[0.05] text-[var(--hig-secondary)] dark:bg-white/[0.08]'
              }`}
            >
              {alertEnabled ? <Bell className="h-3 w-3" /> : <BellOff className="h-3 w-3" />}
              <span>{alertEnabled ? 'เตือนเปิด' : 'เงียบ'}</span>
            </button>
            <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${probeBadge.cls}`}>
              <span className={`h-1.5 w-1.5 rounded-full ${probeBadge.dot}`} />
              {probeBadge.text}
            </span>
          </div>
        </div>

        <div className="mb-2 flex items-baseline justify-between">
          <div>
            <span className="text-[26px] font-semibold leading-none tabular-nums">
              {probe.latencyMs ?? '--'}
            </span>
            <span className="ml-1 text-[12px] text-[var(--hig-secondary)]">ms</span>
          </div>
          <span className="text-[11px] text-[var(--hig-secondary)]">
            {snapshot?.networkType ?? '—'}
          </span>
        </div>

        <LatencySparkline values={pingHistory} />
      </section>

      {/* Footer */}
      <footer className="mt-auto pt-1 text-center text-[11px] text-[var(--hig-secondary)]">
        {notice ? (
          <span className="inline-block rounded-full bg-black/80 px-3 py-1 text-white dark:bg-white/90 dark:text-black">
            {notice}
          </span>
        ) : (
          <div className="flex items-center justify-center gap-2">
            <span>
              อัปเดตล่าสุด{' '}
              {new Date(snapshot?.timestamp ?? probe.checkedAt).toLocaleTimeString('th-TH', {
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit'
              })}
            </span>
            {otaActive && (
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="font-medium text-[var(--hig-blue)]"
              >
                • โหลด OTA ใหม่
              </button>
            )}
          </div>
        )}
      </footer>

      <WifiQrModal
        open={qrOpen}
        onClose={() => setQrOpen(false)}
        config={qrConfig}
        onSave={handleSaveQr}
        onClear={handleClearQr}
      />
    </div>
  );
}
