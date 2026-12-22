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
  ShieldCheck,
  Users
} from 'lucide-react';
import { PocketRouter, isLiveOtaOrigin, isNativeAndroid } from './plugins/pocketRouter';
import { probeInternetHealth } from './services/internetProbe';
import { triggerWatchdogAlert } from './services/alertChime';
import {
  appendSecurityLog,
  clearSecurityLogs,
  computeSecurityAudit,
  getDeviceKey,
  hasEncryptedQrVault,
  loadSecurityLogs,
  loadTrustedDevices,
  saveTrustedDevices,
  type SecurityLogEntry,
  type TrustedDevice
} from './services/securityMonitor';
import { LatencySparkline } from './components/LatencySparkline';
import { WifiQrModal } from './components/WifiQrModal';
import { SpeedTestPanel } from './components/SpeedTestPanel';
import { SecurityPanel } from './components/SecurityPanel';
import { UptimeClock } from './components/UptimeClock';
import type {
  ConnectedDevice,
  ConnectedDevicesResult,
  PermissionStatusResult,
  ProbeResult,
  RouterSnapshot,
  WifiQrConfig
} from './types/router';

const APP_VERSION = 'v2.4.2';
const POLL_MS = 2500;
const PROBE_EVERY_TICKS = 2;
const MAX_PING_POINTS = 18;
const QR_STORAGE_KEY = 'pocket_router_wifi_qr_v1';
const PREFS_STORAGE_KEY = 'pocket_router_prefs_v1';
const CAP_OPTIONS_MB = [0, 1024, 2048, 5120] as const;

const DEFAULT_QR: WifiQrConfig = {
  ssid: '',
  password: '',
  encryption: 'WPA'
};

interface RouterPrefs {
  dataCapMb: number;
  alertEnabled: boolean;
}

function loadPrefs(): RouterPrefs {
  try {
    const raw = localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return { dataCapMb: 0, alertEnabled: false };
    const parsed = JSON.parse(raw) as Partial<RouterPrefs>;
    const cap =
      typeof parsed.dataCapMb === 'number' &&
      CAP_OPTIONS_MB.includes(parsed.dataCapMb as (typeof CAP_OPTIONS_MB)[number])
        ? parsed.dataCapMb
        : 0;
    return { dataCapMb: cap, alertEnabled: Boolean(parsed.alertEnabled) };
  } catch {
    return { dataCapMb: 0, alertEnabled: false };
  }
}

function savePrefs(prefs: RouterPrefs): void {
  try {
    localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // ignore
  }
}

function loadQrConfig(): WifiQrConfig {
  if (hasEncryptedQrVault()) return DEFAULT_QR;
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

export default function App() {
  const initialPrefs = useMemo(loadPrefs, []);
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
  const [dataCapMb, setDataCapMb] = useState<number>(initialPrefs.dataCapMb);
  const [alertEnabled, setAlertEnabled] = useState<boolean>(initialPrefs.alertEnabled);
  const [bottomTab, setBottomTab] = useState<'watchdog' | 'speed' | 'security'>('watchdog');
  const [scanResult, setScanResult] = useState<ConnectedDevicesResult | null>(null);
  const [trustedDevices, setTrustedDevices] = useState<TrustedDevice[]>(loadTrustedDevices);
  const [securityLogs, setSecurityLogs] = useState<SecurityLogEntry[]>(loadSecurityLogs);
  const [vaultLocked, setVaultLocked] = useState<boolean>(() => hasEncryptedQrVault());
  const [isScanning, setIsScanning] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isToggling, setIsToggling] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  const [qrConfig, setQrConfig] = useState<WifiQrConfig>(loadQrConfig);
  const [notice, setNotice] = useState<string | null>(null);

  const prevSampleRef = useRef<{ rx: number; tx: number; ts: number } | null>(null);
  const lastAlertAtRef = useRef(0);
  const capWarnedRef = useRef(false);
  const tickRef = useRef(0);
  const inFlightRef = useRef(false);
  const card4Ref = useRef<HTMLElement | null>(null);
  const alertEnabledRef = useRef(alertEnabled);
  const noticeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    alertEnabledRef.current = alertEnabled;
  }, [alertEnabled]);

  const showNotice = useCallback((msg: string) => {
    if (noticeTimerRef.current !== null) {
      window.clearTimeout(noticeTimerRef.current);
    }
    setNotice(msg);
    noticeTimerRef.current = window.setTimeout(() => {
      setNotice((prev) => (prev === msg ? null : prev));
      noticeTimerRef.current = null;
    }, 3500);
  }, []);

  useEffect(() => () => {
    if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current);
  }, []);

  useEffect(() => {
    savePrefs({ dataCapMb, alertEnabled });
  }, [dataCapMb, alertEnabled]);

  const securityAudit = useMemo(
    () =>
      computeSecurityAudit(
        scanResult?.devices ?? [],
        trustedDevices,
        qrConfig,
        vaultLocked
      ),
    [scanResult, trustedDevices, qrConfig, vaultLocked]
  );

  const trustedKeySet = useMemo(
    () => new Set(trustedDevices.map((t) => t.key)),
    [trustedDevices]
  );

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
        setSessionBase((prev) => prev ?? { rx: snap.totalRxBytes, tx: snap.totalTxBytes });

        const prev = prevSampleRef.current;
        if (prev && snap.timestamp > prev.ts) {
          const dtSec = (snap.timestamp - prev.ts) / 1000;
          setRxRate(Math.max(0, snap.totalRxBytes - prev.rx) / dtSec);
          setTxRate(Math.max(0, snap.totalTxBytes - prev.tx) / dtSec);
        }
        prevSampleRef.current = { rx: snap.totalRxBytes, tx: snap.totalTxBytes, ts: snap.timestamp };
      } else {
        showNotice('Native Plugin error: ' + String(snapRes.reason?.message ?? snapRes.reason));
      }

      if (probeRes.status === 'fulfilled' && probeRes.value !== null) {
        const p = probeRes.value;
        setProbe(p);
        setPingHistory((prev) => [...prev.slice(-(MAX_PING_POINTS - 1)), p.latencyMs]);

        if (alertEnabledRef.current && (p.status === 'offline' || p.status === 'high_latency')) {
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

    return () => window.clearInterval(poll);
  }, [refresh]);

  const sessionTotalBytes = useMemo(() => {
    if (!snapshot || !sessionBase) return 0;
    return Math.max(0, snapshot.totalRxBytes - sessionBase.rx) +
      Math.max(0, snapshot.totalTxBytes - sessionBase.tx);
  }, [snapshot, sessionBase]);

  const capProgressPct =
    dataCapMb > 0 ? Math.min(100, Math.round((sessionTotalBytes / (dataCapMb * 1_048_576)) * 100)) : 0;

  useEffect(() => {
    if (dataCapMb === 0) {
      capWarnedRef.current = false;
      return;
    }
    if (capProgressPct >= 100 && !capWarnedRef.current) {
      capWarnedRef.current = true;
      showNotice(`ใช้ข้อมูลครบโควต้า ${dataCapMb / 1024} GB แล้ว`);
      setSecurityLogs(appendSecurityLog('warn', `ใช้ข้อมูลถึงโควต้า ${dataCapMb / 1024} GB`));
      if (alertEnabled) triggerWatchdogAlert('high_latency');
    }
  }, [capProgressPct, dataCapMb, alertEnabled, showNotice]);

  const handleOpenSecurityTab = () => {
    setBottomTab('security');
    window.requestAnimationFrame(() => {
      card4Ref.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  };

  const handleScanDevices = useCallback(async () => {
    if (isScanning) return;
    setIsScanning(true);
    try {
      const res = await PocketRouter.scanConnectedDevices();
      setScanResult(res);
      const unknown = res.devices.filter((d) => !trustedKeySet.has(getDeviceKey(d)));
      if (unknown.length > 0) {
        const ips = unknown.map((u) => u.ip).join(', ');
        showNotice(`พบอุปกรณ์แปลกปลอม ${unknown.length} เครื่อง!`);
        setSecurityLogs(appendSecurityLog('alert', `พบอุปกรณ์แปลกปลอม: ${ips}`));
        triggerWatchdogAlert('offline');
      } else if (res.devices.length > 0) {
        showNotice(`อุปกรณ์ทั้ง ${res.devices.length} เครื่องอยู่ในรายการเชื่อถือ`);
      } else if (res.note) {
        showNotice(res.note);
      }
    } catch {
      showNotice('สแกนอุปกรณ์ในวง Hotspot ไม่สำเร็จ');
    } finally {
      setIsScanning(false);
    }
  }, [isScanning, trustedKeySet, showNotice]);

  const handleToggleTrust = (dev: ConnectedDevice) => {
    const key = getDeviceKey(dev);
    const exists = trustedDevices.some((t) => t.key === key);
    let next: TrustedDevice[];
    if (exists) {
      next = trustedDevices.filter((t) => t.key !== key);
      setSecurityLogs(appendSecurityLog('warn', `ถอดสิทธิ์เชื่อถือ: ${dev.hostname ?? dev.ip}`));
      showNotice(`ถอด ${dev.hostname ?? dev.ip} ออกจากรายการเชื่อถือ`);
    } else {
      next = [
        ...trustedDevices,
        {
          key,
          ip: dev.ip,
          mac: dev.mac,
          label: dev.hostname ?? dev.ip,
          trustedAt: Date.now()
        }
      ];
      setSecurityLogs(appendSecurityLog('info', `ยืนยันเครื่องเชื่อถือ: ${dev.hostname ?? dev.ip}`));
      showNotice(`บันทึก ${dev.hostname ?? dev.ip} เป็นเครื่องเชื่อถือแล้ว`);
    }
    setTrustedDevices(next);
    saveTrustedDevices(next);
  };

  const handleToggleKeepAlive = async () => {
    if (isToggling) return;
    setIsToggling(true);
    try {
      const next = !(snapshot?.keepAliveActive ?? false);
      await PocketRouter.setKeepAlive({ enabled: next });
      if (next && snapshot) {
        setSessionBase({ rx: snapshot.totalRxBytes, tx: snapshot.totalTxBytes });
        capWarnedRef.current = false;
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
    capWarnedRef.current = false;
    showNotice('รีเซ็ตยอดใช้ข้อมูลรอบนี้แล้ว');
  };

  const handleCycleCap = () => {
    const idx = CAP_OPTIONS_MB.indexOf(dataCapMb as (typeof CAP_OPTIONS_MB)[number]);
    const next = CAP_OPTIONS_MB[(idx + 1) % CAP_OPTIONS_MB.length];
    setDataCapMb(next);
    capWarnedRef.current = false;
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

  const handleSaveQr = (next: WifiQrConfig, encryptedWithPin: boolean) => {
    setQrConfig(next);
    setVaultLocked(encryptedWithPin);
    if (encryptedWithPin) {
      try {
        localStorage.removeItem(QR_STORAGE_KEY);
      } catch {
        // ignore
      }
      setSecurityLogs(appendSecurityLog('info', 'เข้ารหัส Wi-Fi QR Vault ด้วย AES-256-GCM'));
      showNotice('เข้ารหัส Wi-Fi QR Vault แล้ว');
    } else {
      try {
        localStorage.setItem(QR_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
    }
  };

  const handleClearQr = () => {
    setQrConfig(DEFAULT_QR);
    setVaultLocked(false);
    try {
      localStorage.removeItem(QR_STORAGE_KEY);
    } catch {
      // ignore
    }
    setSecurityLogs(appendSecurityLog('info', 'ล้างข้อมูล Wi-Fi QR Vault'));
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
  const speedLabel = diag?.cellularBand
    ? `${snapshot?.networkType ?? '5G'} ${diag.cellularBand.split(' ')[0]}`
    : snapshot?.networkType ?? 'Network';

  return (
    <div className="safe-area-shell mx-auto flex min-h-full max-w-md flex-col gap-2.5">
      {/* Header */}
      <header className="flex items-center justify-between pt-0.5">
        <div className="flex items-center gap-2.5">
          <div
            className={`flex h-10 w-10 items-center justify-center rounded-2xl transition ${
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
            onClick={handleOpenSecurityTab}
            aria-label="สถานะความปลอดภัย"
            className={`hig-card relative flex h-11 w-11 items-center justify-center rounded-full active:scale-95 ${
              securityAudit.status === 'alert'
                ? 'text-[#D70015] dark:text-[#FF453A]'
                : securityAudit.status === 'warning'
                  ? 'text-[#B25000] dark:text-[#FF9F0A]'
                  : 'text-[#248A3D] dark:text-[#30D158]'
            }`}
          >
            {securityAudit.status === 'safe' ? (
              <ShieldCheck className="h-5 w-5" />
            ) : (
              <ShieldAlert className="h-5 w-5" />
            )}
            {securityAudit.status !== 'safe' && (
              <>
                <span
                  aria-hidden="true"
                  className={`absolute right-2 top-2 h-2 w-2 rounded-full ring-2 ring-[var(--hig-card)] ${
                    securityAudit.status === 'alert' ? 'bg-[#FF3B30] animate-pulse' : 'bg-[#FF9500]'
                  }`}
                />
                <span className="sr-only">มีความเสี่ยงความปลอดภัย</span>
              </>
            )}
          </button>
          <button
            type="button"
            onClick={() => setQrOpen(true)}
            aria-label="แชร์ Wi-Fi QR Code"
            className="hig-card flex h-11 w-11 items-center justify-center rounded-full text-[var(--hig-blue)] active:scale-95"
          >
            <QrCode className="h-5 w-5" />
          </button>
          <button
            type="button"
            onClick={() => void refresh(true)}
            disabled={isRefreshing}
            aria-label="รีเฟรช"
            className="hig-card flex h-11 w-11 items-center justify-center rounded-full text-[var(--hig-blue)] active:scale-95 disabled:opacity-50"
          >
            <RefreshCw className={`h-5 w-5 ${isRefreshing ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </header>

      {/* Permission Banner */}
      {missingPermission && (
        <button
          type="button"
          onClick={() => void handleRequestPermissions()}
          className="flex min-h-[44px] items-center gap-2.5 rounded-2xl bg-[#FF9500]/14 px-3.5 py-2 text-left text-[12px] text-[#B25000] active:scale-[0.99] dark:text-[#FF9F0A]"
        >
          <ShieldAlert className="h-4 w-4 shrink-0" />
          <span className="flex-1 leading-snug">
            อนุญาตสิทธิ์โทรศัพท์และตำแหน่งเพื่อล็อกอ่านซิม Data และย่าน 5G/4G
          </span>
          <span className="font-semibold">อนุญาต</span>
        </button>
      )}

      {/* Card 1: Always-On Engine & Live Traffic */}
      <section className="hig-card rounded-[22px] p-3.5 shadow-sm">
        <div className="mb-2.5 flex items-center justify-between">
          <div>
            <div className="flex items-center gap-2 text-[12px] font-medium text-[var(--hig-secondary)]">
              <span>โหมด Always-On</span>
              {snapshot?.batteryPercent !== null && snapshot?.batteryPercent !== undefined && (
                <span className="inline-flex items-center gap-0.5 text-[11px] tabular-nums">
                  <BatteryCharging className={`h-3.5 w-3.5 ${snapshot.isCharging ? 'text-[#34C759]' : ''}`} />
                  {snapshot.batteryPercent}%
                </span>
              )}
            </div>
            <UptimeClock active={active} startedAt={snapshot?.keepAliveStartedAt ?? null} />
          </div>

          <button
            type="button"
            onClick={() => void handleToggleKeepAlive()}
            disabled={isToggling}
            className={`flex min-h-[44px] items-center gap-1.5 rounded-full px-4 text-[13px] font-semibold text-white transition active:scale-95 disabled:opacity-60 ${
              active ? 'bg-[#34C759]' : 'bg-[#007AFF]'
            }`}
          >
            <Power className="h-4 w-4" />
            <span>{active ? 'ทำงานอยู่' : 'เปิดโหมด'}</span>
          </button>
        </div>

        <div className="grid grid-cols-3 gap-2">
          <div className="rounded-xl bg-black/[0.03] px-2.5 py-2 dark:bg-white/[0.05]">
            <div className="flex items-center gap-1 text-[11px] text-[var(--hig-secondary)]">
              <ArrowDown className="h-3 w-3 text-[#34C759]" />
              <span>Download</span>
            </div>
            <div className="mt-0.5 text-[13px] font-semibold tabular-nums">{formatRate(rxRate)}</div>
          </div>
          <div className="rounded-xl bg-black/[0.03] px-2.5 py-2 dark:bg-white/[0.05]">
            <div className="flex items-center gap-1 text-[11px] text-[var(--hig-secondary)]">
              <ArrowUp className="h-3 w-3 text-[#007AFF]" />
              <span>Upload</span>
            </div>
            <div className="mt-0.5 text-[13px] font-semibold tabular-nums">{formatRate(txRate)}</div>
          </div>
          <div className="rounded-xl bg-black/[0.03] px-2.5 py-2 dark:bg-white/[0.05]">
            <div className="text-[11px] text-[var(--hig-secondary)]">ใช้ไปรอบนี้</div>
            <div className="mt-0.5 text-[13px] font-semibold tabular-nums">
              {formatBytes(sessionTotalBytes)}
            </div>
          </div>
        </div>

        <div className="mt-2 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={handleCycleCap}
            className="inline-flex min-h-[36px] items-center rounded-full bg-black/[0.04] px-3 text-[11px] font-medium text-[var(--hig-blue)] active:scale-95 dark:bg-white/[0.07]"
          >
            {dataCapMb > 0 ? `โควต้า ${dataCapMb / 1024} GB (${capProgressPct}%)` : '+ โควต้าเตือนข้อมูล'}
          </button>

          <button
            type="button"
            onClick={handleResetSession}
            className="inline-flex min-h-[36px] items-center gap-1 rounded-full bg-black/[0.04] px-3 text-[11px] font-medium text-[var(--hig-secondary)] active:scale-95 dark:bg-white/[0.07]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>รีเซ็ตยอด</span>
          </button>
        </div>

        {dataCapMb > 0 && (
          <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-black/[0.08] dark:bg-white/[0.12]">
            <div
              className={`h-full rounded-full transition-all ${
                capProgressPct >= 90 ? 'bg-[#FF3B30]' : capProgressPct >= 70 ? 'bg-[#FF9500]' : 'bg-[#34C759]'
              }`}
              style={{ width: `${capProgressPct}%` }}
            />
          </div>
        )}
      </section>

      {/* Card 2: Band & Slowness Diagnosis */}
      <section className="hig-card rounded-[22px] p-3.5 shadow-sm">
        <div className="mb-2 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-[13px] font-medium text-[var(--hig-secondary)]">
            <Radio className="h-4 w-4 text-[var(--hig-blue)]" />
            <span>ย่านสัญญาณ & ความช้า</span>
          </div>
          <span className="truncate rounded-full bg-[#007AFF]/12 px-2.5 py-0.5 text-[11px] font-semibold text-[#007AFF] dark:text-[#0A84FF]">
            {snapshot?.dataSimLabel ?? snapshot?.carrierName ?? snapshot?.networkType ?? '—'}
          </span>
        </div>

        <div
          className={`mb-2 flex items-start gap-2 rounded-2xl px-3 py-2 text-[12px] ${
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
            <div className="font-semibold leading-snug">{diag?.verdict ?? 'กำลังวิเคราะห์ย่านสัญญาณ...'}</div>
            {diag?.recommendation && (
              <div className="mt-0.5 text-[11px] leading-snug opacity-90">{diag.recommendation}</div>
            )}
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2">
          <div className="rounded-xl bg-black/[0.03] px-2.5 py-2 dark:bg-white/[0.05]">
            <div className="text-[11px] text-[var(--hig-secondary)]">ย่านซิมเน็ต</div>
            <div className="mt-0.5 truncate text-[12px] font-semibold">
              {diag?.cellularBand ?? snapshot?.networkType ?? '—'}
            </div>
            <div className="text-[11px] text-[var(--hig-secondary)] tabular-nums">
              {snapshot?.dbm != null ? `${snapshot.dbm} dBm` : '-- dBm'}
            </div>
          </div>

          <div className="rounded-xl bg-black/[0.03] px-2.5 py-2 dark:bg-white/[0.05]">
            <div className="text-[11px] text-[var(--hig-secondary)]">SINR</div>
            <div className="mt-0.5 text-[12px] font-semibold tabular-nums">
              {diag?.sinrDb != null ? `${diag.sinrDb} dB` : '—'}
            </div>
            <div className="text-[11px] text-[var(--hig-secondary)] tabular-nums">
              RSRQ {diag?.rsrqDb != null ? `${diag.rsrqDb}` : '—'}
            </div>
          </div>

          <div className="rounded-xl bg-black/[0.03] px-2.5 py-2 dark:bg-white/[0.05]">
            <div className="text-[11px] text-[var(--hig-secondary)]">Wi-Fi รอบข้าง</div>
            <div className="mt-0.5 text-[12px] font-semibold tabular-nums">
              2.4G: {diag?.nearby24GhzAps ?? 0}
            </div>
            <div className="text-[11px] text-[var(--hig-secondary)] tabular-nums">
              5G: {diag?.nearby5GhzAps ?? 0} AP
            </div>
          </div>
        </div>
      </section>

      {/* Card 3: Connected Devices Scanner + Trusted Allowlist / Intruder Detection */}
      <section className="hig-card rounded-[22px] p-3.5 shadow-sm">
        <div className="mb-2 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-[13px] font-medium text-[var(--hig-secondary)]">
            <Users className="h-4 w-4 text-[var(--hig-blue)]" />
            <span>เครื่องที่เชื่อมต่อ ({scanResult ? scanResult.devices.length : '—'})</span>
            {securityAudit.unknownDevices.length > 0 && (
              <span className="rounded-full bg-[#FF3B30]/15 px-2 py-0.5 text-[11px] font-semibold text-[#D70015] dark:text-[#FF453A]">
                แปลกปลอม {securityAudit.unknownDevices.length}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => void handleScanDevices()}
            disabled={isScanning}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-[#007AFF]/14 px-3.5 text-[12px] font-semibold text-[#007AFF] active:scale-95 disabled:opacity-60 dark:bg-[#0A84FF]/18 dark:text-[#0A84FF]"
          >
            <Search className={`h-3.5 w-3.5 ${isScanning ? 'animate-pulse' : ''}`} />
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
            className="inline-flex min-h-[36px] items-center gap-1 px-1.5 font-medium text-[var(--hig-blue)] active:scale-95"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            <span>ตั้งค่า Hotspot</span>
          </button>
        </div>

        {scanResult && scanResult.devices.length > 0 ? (
          <div className="space-y-1.5">
            {scanResult.devices.map((dev) => {
              const isTrusted = trustedKeySet.has(getDeviceKey(dev));
              return (
                <div
                  key={dev.ip}
                  className={`flex items-center justify-between rounded-xl px-3 py-2 ${
                    isTrusted
                      ? 'bg-black/[0.03] dark:bg-white/[0.05]'
                      : 'bg-[#FF3B30]/10 ring-1 ring-[#FF3B30]/30'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <Laptop
                      className={`h-4 w-4 shrink-0 ${
                        isTrusted ? 'text-[var(--hig-blue)]' : 'text-[#FF3B30]'
                      }`}
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 truncate text-[13px] font-semibold tabular-nums">
                        <span className="truncate">{dev.hostname ?? dev.ip}</span>
                        {!isTrusted && (
                          <span className="shrink-0 rounded bg-[#FF3B30] px-1.5 py-0.5 text-[11px] font-bold leading-none text-white">
                            แปลกปลอม
                          </span>
                        )}
                      </div>
                      <div className="truncate text-[11px] text-[var(--hig-secondary)] tabular-nums">
                        {dev.ip} • {dev.deviceHint} • {dev.rttMs} ms
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleToggleTrust(dev)}
                    className={`ml-2 min-h-[36px] shrink-0 rounded-full px-3 text-[11px] font-semibold active:scale-95 ${
                      isTrusted
                        ? 'bg-[#34C759]/14 text-[#248A3D] dark:text-[#30D158]'
                        : 'bg-[#007AFF]/14 text-[#007AFF] dark:text-[#0A84FF]'
                    }`}
                  >
                    {isTrusted ? 'เชื่อถือแล้ว' : 'ยืนยันเครื่อง'}
                  </button>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="rounded-xl bg-black/[0.03] px-3 py-2 text-center text-[11px] text-[var(--hig-secondary)] dark:bg-white/[0.05]">
            {scanResult?.note ?? 'กด "สแกนวง Hotspot" เพื่อตรวจหาเครื่องที่เกาะและตรวจจับอุปกรณ์แปลกปลอม'}
          </div>
        )}
      </section>

      {/* Card 4: Combined 3-Tab Card (Watchdog | Speed | Security) */}
      <section ref={card4Ref} className="hig-card rounded-[22px] p-3.5 shadow-sm">
        <div
          role="tablist"
          aria-label="เครื่องมือตรวจสอบเราเตอร์"
          className="mb-2.5 grid w-full grid-cols-3 rounded-xl bg-black/[0.06] p-0.5 text-[12px] dark:bg-white/[0.1]"
        >
          <button
            type="button"
            role="tab"
            aria-selected={bottomTab === 'watchdog'}
            onClick={() => setBottomTab('watchdog')}
            className={`min-h-[36px] rounded-lg px-2 font-medium transition ${
              bottomTab === 'watchdog'
                ? 'bg-white text-black shadow-sm dark:bg-[#2C2C2E] dark:text-white'
                : 'text-[var(--hig-secondary)]'
            }`}
          >
            Watchdog
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={bottomTab === 'speed'}
            onClick={() => setBottomTab('speed')}
            className={`min-h-[36px] rounded-lg px-2 font-medium transition ${
              bottomTab === 'speed'
                ? 'bg-white text-black shadow-sm dark:bg-[#2C2C2E] dark:text-white'
                : 'text-[var(--hig-secondary)]'
            }`}
          >
            Speed
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={bottomTab === 'security'}
            onClick={() => setBottomTab('security')}
            className={`relative min-h-[36px] rounded-lg px-2 font-medium transition ${
              bottomTab === 'security'
                ? 'bg-white text-black shadow-sm dark:bg-[#2C2C2E] dark:text-white'
                : 'text-[var(--hig-secondary)]'
            }`}
          >
            Security
            {securityAudit.status !== 'safe' && (
              <>
                <span
                  aria-hidden="true"
                  className={`absolute right-2 top-2 h-1.5 w-1.5 rounded-full ${
                    securityAudit.status === 'alert' ? 'bg-[#FF3B30]' : 'bg-[#FF9500]'
                  }`}
                />
                <span className="sr-only">มีความเสี่ยงความปลอดภัย</span>
              </>
            )}
          </button>
        </div>

        {bottomTab === 'watchdog' ? (
          <div>
            <div className="mb-2 flex items-center justify-between gap-2">
              <div className="flex items-baseline gap-1">
                <Activity className="mr-1 h-4 w-4 self-center text-[var(--hig-blue)]" />
                <span className="text-[26px] font-semibold leading-none tabular-nums">
                  {probe.latencyMs ?? '--'}
                </span>
                <span className="text-[12px] text-[var(--hig-secondary)]">ms</span>
                <span className="ml-1.5 text-[11px] text-[var(--hig-secondary)]">
                  • {snapshot?.networkType ?? '—'}
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold ${probeBadge.cls}`}>
                  <span className={`h-1.5 w-1.5 rounded-full ${probeBadge.dot}`} />
                  {probeBadge.text}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const next = !alertEnabled;
                    setAlertEnabled(next);
                    showNotice(next ? 'เปิดเสียง/สั่นเตือนเมื่อเน็ตหลุดหรือหน่วง' : 'ปิดการแจ้งเตือนแล้ว');
                  }}
                  aria-label="สลับเสียงเตือน Watchdog"
                  className={`inline-flex min-h-[36px] items-center gap-1 rounded-full px-2.5 text-[11px] font-semibold active:scale-95 ${
                    alertEnabled
                      ? 'bg-[#FF9500]/16 text-[#B25000] dark:text-[#FF9F0A]'
                      : 'bg-black/[0.05] text-[var(--hig-secondary)] dark:bg-white/[0.08]'
                  }`}
                >
                  {alertEnabled ? <Bell className="h-3.5 w-3.5" /> : <BellOff className="h-3.5 w-3.5" />}
                  <span>{alertEnabled ? 'เตือน' : 'เงียบ'}</span>
                </button>
              </div>
            </div>
            <LatencySparkline values={pingHistory} />
          </div>
        ) : bottomTab === 'speed' ? (
          <SpeedTestPanel networkLabel={speedLabel} />
        ) : (
          <SecurityPanel
            audit={securityAudit}
            logs={securityLogs}
            onClearLogs={() => {
              clearSecurityLogs();
              setSecurityLogs([]);
              showNotice('ล้างบันทึกความปลอดภัยแล้ว');
            }}
            onPasswordGenerated={() => {
              setSecurityLogs(appendSecurityLog('info', 'สร้างรหัสผ่าน Hotspot ใหม่ (16 ตัว CSPRNG)'));
            }}
            onOpenHotspotSettings={() => void handleOpenSettings()}
          />
        )}
      </section>

      {/* Footer */}
      <footer className="mt-auto pt-0.5 text-center text-[11px] text-[var(--hig-secondary)]">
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
              className="min-h-[32px] px-1 font-medium text-[var(--hig-blue)]"
            >
              • โหลด OTA ใหม่
            </button>
          )}
        </div>
      </footer>

      {/* Floating Toast Notice */}
      {notice && (
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-none fixed bottom-5 left-1/2 z-40 max-w-[90vw] -translate-x-1/2"
        >
          <div className="rounded-full bg-black/85 px-4 py-2 text-center text-[12px] font-medium text-white shadow-lg backdrop-blur-md dark:bg-white/90 dark:text-black">
            {notice}
          </div>
        </div>
      )}

      <WifiQrModal
        open={qrOpen}
        onClose={() => setQrOpen(false)}
        config={qrConfig}
        onSave={handleSaveQr}
        onClear={handleClearQr}
        onVaultUnlocked={(cfg) => {
          setQrConfig(cfg);
          setSecurityLogs(appendSecurityLog('info', 'ปลดล็อก Wi-Fi QR Vault'));
        }}
      />
    </div>
  );
}
