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
  Cloud,
  Download,
  ExternalLink,
  Gauge,
  Laptop,
  LayoutGrid,
  Moon,
  Power,
  QrCode,
  Radar,
  Radio,
  RefreshCw,
  RotateCcw,
  Search,
  Shield,
  ShieldAlert,
  Sun,
  Users
} from 'lucide-react';
import { PocketRouter, isLiveOtaOrigin, isNativeAndroid } from './plugins/pocketRouter';
import { probeInternetHealth } from './services/internetProbe';
import { triggerWatchdogAlert } from './services/alertChime';
import {
  CURRENT_APP_VERSION,
  applyOtaPatch,
  checkForOtaPatchDetailed,
  type OtaPatchInfo
} from './services/otaUpdater';
import {
  appendSecurityLog,
  clearSecurityLogs,
  computeSecurityAudit,
  getDeviceKey,
  hasEncryptedQrVault,
  loadPasswordRotatedAt,
  loadSecurityLogs,
  loadTrustedDevices,
  markPasswordRotated,
  saveTrustedDevices,
  type SecurityLogEntry,
  type TrustedDevice
} from './services/securityMonitor';
import { LatencySparkline } from './components/LatencySparkline';
import { WifiQrModal } from './components/WifiQrModal';
import { SpeedTestPanel } from './components/SpeedTestPanel';
import { SecurityPanel } from './components/SecurityPanel';
import { CloudServicePanel } from './components/CloudServicePanel';
import { NearbyScannerPanel } from './components/NearbyScannerPanel';
import {
  createFreshCredentials,
  fetchRemoteTelemetry,
  fetchServiceHealth,
  loadCloudCredentials,
  parseRemoteMonitorFromUrl,
  pushTelemetryHeartbeat,
  saveCloudCredentials,
  sendCloudAlert,
  type CloudCredentials,
  type RemoteTelemetryResponse,
  type ServiceHealth
} from './services/cloudService';
import { UptimeClock } from './components/UptimeClock';
import type {
  ConnectedDevice,
  ConnectedDevicesResult,
  PermissionStatusResult,
  ProbeResult,
  RouterSnapshot,
  WifiQrConfig
} from './types/router';

const APP_VERSION = CURRENT_APP_VERSION;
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

type MainNavTab = 'overview' | 'clients' | 'tools';
type ToolSubTab = 'cloud' | 'security' | 'speed';
type ClientSubTab = 'hotspot' | 'nearby';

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
    const sanitized: WifiQrConfig = {
      ssid: typeof parsed.ssid === 'string' ? parsed.ssid : '',
      password: '',
      encryption: parsed.encryption === 'nopass' ? 'nopass' : 'WPA'
    };
    // Strip any legacy plaintext password from localStorage immediately.
    if (typeof parsed.password === 'string' && parsed.password.length > 0) {
      localStorage.setItem(
        QR_STORAGE_KEY,
        JSON.stringify({ ssid: sanitized.ssid, encryption: sanitized.encryption })
      );
    }
    return sanitized;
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

function SignalBars({ level }: { level: number }) {
  const heights = [6, 9, 12, 15];
  return (
    <div role="img" className="inline-flex items-end gap-[2.5px]" aria-label={`ความแรงสัญญาณ ${level} จาก 4 ขีด`}>
      {heights.map((h, idx) => {
        const filled = idx < level;
        const barColor =
          level >= 3 ? 'bg-[var(--v-green)]' : level === 2 ? 'bg-[var(--v-amber)]' : 'bg-[var(--v-red)]';
        return (
          <span
            key={h}
            style={{ height: `${h}px` }}
            className={`w-[3px] rounded-full transition-colors ${
              filled ? barColor : 'bg-[var(--v-border-strong)]'
            }`}
          />
        );
      })}
    </div>
  );
}

type ThemeMode = 'system' | 'dark' | 'light';
const THEME_KEY = 'pocket_router_theme_v1';

function loadThemeMode(): ThemeMode {
  try {
    const raw = localStorage.getItem(THEME_KEY);
    return raw === 'dark' || raw === 'light' ? raw : 'system';
  } catch {
    return 'system';
  }
}

function triggerHaptic(ms = 10): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(ms);
    }
  } catch {
    // ignore unsupported vibrate
  }
}

export default function App() {
  const initialPrefs = useMemo(loadPrefs, []);
  const [activeNav, setActiveNav] = useState<MainNavTab>('overview');
  const [toolTab, setToolTab] = useState<ToolSubTab>('security');
  const [clientTab, setClientTab] = useState<ClientSubTab>('hotspot');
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
  const [scanResult, setScanResult] = useState<ConnectedDevicesResult | null>(null);
  const [scanError, setScanError] = useState(false);
  const [trustedDevices, setTrustedDevices] = useState<TrustedDevice[]>(loadTrustedDevices);
  const [securityLogs, setSecurityLogs] = useState<SecurityLogEntry[]>(loadSecurityLogs);
  const [vaultLocked, setVaultLocked] = useState<boolean>(() => hasEncryptedQrVault());
  const [passwordRotatedAt, setPasswordRotatedAt] = useState<number | null>(loadPasswordRotatedAt);
  const [isScanning, setIsScanning] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isToggling, setIsToggling] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  const [qrConfig, setQrConfig] = useState<WifiQrConfig>(loadQrConfig);
  const [notice, setNotice] = useState<string | null>(null);
  const [isBooting, setIsBooting] = useState(true);
  const [themeMode, setThemeMode] = useState<ThemeMode>(loadThemeMode);
  const [availableUpdate, setAvailableUpdate] = useState<OtaPatchInfo | null>(null);
  const [isCheckingUpdate, setIsCheckingUpdate] = useState(false);
  const [isApplyingUpdate, setIsApplyingUpdate] = useState(false);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [cloudCreds, setCloudCreds] = useState<CloudCredentials>(loadCloudCredentials);
  const [serviceHealth, setServiceHealth] = useState<ServiceHealth | null>(null);
  const [lastCloudSyncAt, setLastCloudSyncAt] = useState<number | null>(null);
  const [isCloudSyncing, setIsCloudSyncing] = useState(false);
  const [remoteTarget] = useState(() => parseRemoteMonitorFromUrl());
  const [remoteData, setRemoteData] = useState<RemoteTelemetryResponse | null>(null);

  const prevSampleRef = useRef<{ rx: number; tx: number; ts: number } | null>(null);
  const lastAlertAtRef = useRef(0);
  const capWarnedRef = useRef(false);
  const tickRef = useRef(0);
  const inFlightRef = useRef(false);
  const alertEnabledRef = useRef(alertEnabled);
  const noticeTimerRef = useRef<number | null>(null);
  const applyResetTimerRef = useRef<number | null>(null);
  const appShellRef = useRef<HTMLDivElement | null>(null);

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
    if (applyResetTimerRef.current !== null) window.clearTimeout(applyResetTimerRef.current);
  }, []);

  useEffect(() => {
    savePrefs({ dataCapMb, alertEnabled });
  }, [dataCapMb, alertEnabled]);

  useEffect(() => {
    const root = document.documentElement;
    if (themeMode === 'system') {
      delete root.dataset.theme;
    } else {
      root.dataset.theme = themeMode;
    }
    try {
      localStorage.setItem(THEME_KEY, themeMode);
    } catch {
      // ignore
    }
  }, [themeMode]);

  const handleCycleTheme = () => {
    triggerHaptic(8);
    setThemeMode((prev) => {
      const next: ThemeMode = prev === 'system' ? 'dark' : prev === 'dark' ? 'light' : 'system';
      showNotice(
        next === 'dark' ? 'เปลี่ยนเป็นธีมมืด' : next === 'light' ? 'เปลี่ยนเป็นธีมสว่าง' : 'ใช้ธีมตามระบบ'
      );
      return next;
    });
  };

  const clientsReadable =
    scanResult !== null &&
    !scanError &&
    !(Boolean(snapshot?.clientListRestricted) && scanResult.devices.length === 0);

  const securityAudit = useMemo(
    () =>
      computeSecurityAudit(
        scanResult?.devices ?? [],
        trustedDevices,
        qrConfig,
        vaultLocked,
        passwordRotatedAt,
        clientsReadable
      ),
    [scanResult, trustedDevices, qrConfig, vaultLocked, passwordRotatedAt, clientsReadable]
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

  const sessionTotalBytes = useMemo(() => {
    if (!snapshot || !sessionBase) return 0;
    return Math.max(0, snapshot.totalRxBytes - sessionBase.rx) +
      Math.max(0, snapshot.totalTxBytes - sessionBase.tx);
  }, [snapshot, sessionBase]);

  const pushCloudNow = useCallback(async (manual = false) => {
    if (!snapshot) {
      if (manual) showNotice('ยังไม่มีข้อมูลสถานะสำหรับซิงก์');
      return;
    }
    setIsCloudSyncing(true);
    try {
      const res = await pushTelemetryHeartbeat(cloudCreds, {
        routerId: cloudCreds.routerId,
        keepAliveActive: snapshot.keepAliveActive,
        batteryPercent: snapshot.batteryPercent ?? null,
        isCharging: Boolean(snapshot.isCharging),
        networkType: snapshot.networkType,
        cellularBand: snapshot.bandDiagnosis?.cellularBand ?? null,
        dataSimLabel: snapshot.dataSimLabel ?? snapshot.carrierName ?? null,
        dbm: snapshot.dbm ?? null,
        sinrDb: snapshot.bandDiagnosis?.sinrDb ?? null,
        level: snapshot.level,
        latencyMs: probe.latencyMs,
        probeStatus: probe.status,
        rxRate,
        txRate,
        sessionTotalBytes,
        connectedCount: scanResult?.devices.length ?? 0,
        unknownCount: securityAudit.unknownDevices.length,
        securityScore: securityAudit.score,
        appVersion: APP_VERSION
      });
      if (res.ok && res.updatedAt) {
        setLastCloudSyncAt(res.updatedAt);
        if (manual) showNotice(`ซิงก์ขึ้นคลาวด์แล้ว (${res.storage === 'redis' ? 'Redis' : 'Memory'})`);
      } else if (manual) {
        showNotice('ซิงก์ขึ้นคลาวด์ไม่สำเร็จ');
      }
    } finally {
      setIsCloudSyncing(false);
    }
  }, [
    snapshot,
    cloudCreds,
    probe.latencyMs,
    probe.status,
    rxRate,
    txRate,
    sessionTotalBytes,
    scanResult,
    securityAudit.unknownDevices.length,
    securityAudit.score,
    showNotice
  ]);

  useEffect(() => {
    void fetchServiceHealth().then((h) => {
      if (h) setServiceHealth(h);
    });
  }, []);

  const pushCloudRef = useRef(pushCloudNow);
  useEffect(() => {
    pushCloudRef.current = pushCloudNow;
  }, [pushCloudNow]);

  useEffect(() => {
    if (!cloudCreds.syncEnabled || remoteTarget) return;
    void pushCloudRef.current(false);
    const id = window.setInterval(() => {
      if (!document.hidden) void pushCloudRef.current(false);
    }, 30_000);
    return () => window.clearInterval(id);
  }, [cloudCreds.syncEnabled, remoteTarget]);

  useEffect(() => {
    if (!remoteTarget) return;
    const loadRemote = async () => {
      const data = await fetchRemoteTelemetry(remoteTarget.routerId, remoteTarget.token);
      if (data) setRemoteData(data);
    };
    void loadRemote();
    const id = window.setInterval(() => {
      if (!document.hidden) void loadRemote();
    }, 10_000);
    return () => window.clearInterval(id);
  }, [remoteTarget]);

  const runPatchCheck = useCallback(async (manual = false) => {
    if (manual) setIsCheckingUpdate(true);
    try {
      const result = await checkForOtaPatchDetailed();
      if (result.status === 'update') {
        setAvailableUpdate(result.patch);
        if (manual) showNotice(`พบแพตช์ใหม่ ${result.patch.version}`);
      } else if (result.status === 'up_to_date') {
        setAvailableUpdate(null);
        if (manual) showNotice(`เป็นเวอร์ชันล่าสุดแล้ว (${APP_VERSION})`);
      } else if (manual) {
        showNotice(
          result.reason === 'offline'
            ? 'อุปกรณ์ออฟไลน์อยู่ ไม่สามารถเช็กอัปเดตได้'
            : 'เช็กอัปเดตไม่สำเร็จ กรุณาลองใหม่อีกครั้ง'
        );
      }
    } finally {
      if (manual) setIsCheckingUpdate(false);
    }
  }, [showNotice]);

  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      void runPatchCheck(false);
    };
    const handleOffline = () => {
      setIsOnline(false);
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [runPatchCheck]);

  useEffect(() => {
    const shell = appShellRef.current as (HTMLDivElement & { inert?: boolean }) | null;
    if (shell) {
      shell.inert = Boolean(availableUpdate?.isForced);
    }
  }, [availableUpdate?.isForced]);

  const handleApplyUpdate = async () => {
    if (isApplyingUpdate) return;
    if (!isOnline || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      setIsOnline(false);
      showNotice('อุปกรณ์ออฟไลน์อยู่ กรุณาเชื่อมต่ออินเทอร์เน็ตก่อนอัปเดต');
      return;
    }
    setIsApplyingUpdate(true);
    showNotice('กำลังอัปเดตแพตช์ใหม่...');
    if (applyResetTimerRef.current !== null) {
      window.clearTimeout(applyResetTimerRef.current);
    }
    applyResetTimerRef.current = window.setTimeout(() => {
      setIsApplyingUpdate(false);
      applyResetTimerRef.current = null;
      showNotice('ไม่สามารถรีโหลดแพตช์ได้ กรุณาลองแตะอัปเดตอีกครั้ง');
    }, 8000);
    const started = await applyOtaPatch();
    if (!started) {
      if (applyResetTimerRef.current !== null) {
        window.clearTimeout(applyResetTimerRef.current);
        applyResetTimerRef.current = null;
      }
      setIsApplyingUpdate(false);
      setIsOnline(false);
      showNotice('อุปกรณ์ออฟไลน์อยู่ กรุณาเชื่อมต่ออินเทอร์เน็ตก่อนอัปเดต');
    }
  };

  useEffect(() => {
    let activeMount = true;
    const bootStart = Date.now();
    const safetyTimer = window.setTimeout(() => {
      if (activeMount) setIsBooting(false);
    }, 1800);

    const init = async () => {
      try {
        const perm = await PocketRouter.checkPermissions();
        if (activeMount) setPermissions(perm);
      } catch {
        if (activeMount) setPermissions(null);
      }
      await refresh(true);
      void runPatchCheck(false);
      const elapsed = Date.now() - bootStart;
      const waitMs = Math.max(0, 450 - elapsed);
      window.setTimeout(() => {
        if (activeMount) setIsBooting(false);
      }, waitMs);
    };
    void init();

    const poll = window.setInterval(() => {
      if (!document.hidden) void refresh(false);
    }, POLL_MS);

    const patchPoll = window.setInterval(() => {
      if (!document.hidden) void runPatchCheck(false);
    }, 180_000);

    const onVisibility = () => {
      if (!document.hidden) void runPatchCheck(false);
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      activeMount = false;
      window.clearTimeout(safetyTimer);
      window.clearInterval(poll);
      window.clearInterval(patchPoll);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [refresh, runPatchCheck]);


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
      if (alertEnabledRef.current) triggerWatchdogAlert('high_latency');
    }
  }, [capProgressPct, dataCapMb, showNotice]);


  const handleScanDevices = useCallback(async () => {
    if (isScanning) return;
    setIsScanning(true);
    try {
      const res = await PocketRouter.scanConnectedDevices();
      setScanError(false);
      setScanResult(res);
      const unknown = res.devices.filter((d) => !trustedKeySet.has(getDeviceKey(d)));
      if (unknown.length > 0) {
        const ips = unknown.map((u) => u.ip).join(', ');
        showNotice(`พบอุปกรณ์แปลกปลอม ${unknown.length} เครื่อง!`);
        setSecurityLogs(appendSecurityLog('alert', `พบอุปกรณ์แปลกปลอม: ${ips}`));
        if (cloudCreds.syncEnabled) void sendCloudAlert(cloudCreds, 'intruder_detected', `พบอุปกรณ์แปลกปลอม: ${ips}`);
        triggerWatchdogAlert('offline');
      } else if (res.devices.length > 0) {
        showNotice(`อุปกรณ์ทั้ง ${res.devices.length} เครื่องอยู่ในรายการเชื่อถือ`);
      } else if (res.note) {
        showNotice(res.note);
      }
    } catch {
      setScanError(true);
      showNotice('ตรวจไม่ได้: สแกนอุปกรณ์ในวง Hotspot ไม่สำเร็จ');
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

  const handleRevokeTrusted = (key: string) => {
    const target = trustedDevices.find((t) => t.key === key);
    const next = trustedDevices.filter((t) => t.key !== key);
    setTrustedDevices(next);
    saveTrustedDevices(next);
    if (target) {
      setSecurityLogs(appendSecurityLog('warn', `ถอดสิทธิ์เชื่อถือ: ${target.label || target.ip}`));
      showNotice(`ถอด ${target.label || target.ip} ออกจากรายการเชื่อถือแล้ว`);
    }
  };

  const handleMarkPasswordRotated = () => {
    const ts = markPasswordRotated();
    setPasswordRotatedAt(ts);
    setSecurityLogs(appendSecurityLog('info', 'บันทึกรอบเปลี่ยนรหัสผ่าน Hotspot ล่าสุดแล้ว'));
    showNotice('บันทึกการเปลี่ยนรหัสผ่านเรียบร้อย (รอบถัดไป 30 วัน)');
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
      showNotice(next ? 'เปิดโหมดเราเตอร์เปิดค้างแล้ว' : 'ปิดโหมดเราเตอร์เปิดค้างแล้ว');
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
        // Persist only non-sensitive metadata; never store plaintext Wi-Fi password.
        localStorage.setItem(
          QR_STORAGE_KEY,
          JSON.stringify({ ssid: next.ssid, encryption: next.encryption })
        );
      } catch {
        // ignore
      }
      if (next.password) {
        showNotice('เก็บชื่อ Wi-Fi แล้ว (รหัสผ่านใช้เฉพาะรอบนี้ แนะนำตั้ง PIN Vault)');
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
      return { text: 'ปกติ', dot: 'bg-[var(--v-green)]', textCls: 'text-[var(--v-green)]' };
    }
    if (probe.status === 'high_latency') {
      return { text: 'หน่วงสูง', dot: 'bg-[var(--v-amber)]', textCls: 'text-[var(--v-amber)]' };
    }
    if (probe.status === 'offline') {
      return { text: 'เน็ตหลุด', dot: 'bg-[var(--v-red)]', textCls: 'text-[var(--v-red)]' };
    }
    return { text: 'กำลังเช็ก', dot: 'bg-[var(--v-blue)] animate-pulse', textCls: 'text-[var(--v-blue)]' };
  }, [probe.status]);

  const active = snapshot?.keepAliveActive ?? false;
  const diag = snapshot?.bandDiagnosis;
  const otaActive = isLiveOtaOrigin();
  const speedLabel = diag?.cellularBand
    ? `${snapshot?.networkType ?? '5G'} ${diag.cellularBand.split(' ')[0]}`
    : snapshot?.networkType ?? 'เครือข่าย';

  const totalRate = rxRate + txRate;
  const rxPct =
    totalRate <= 0
      ? 0
      : rxRate <= 0
        ? 0
        : txRate <= 0
          ? 100
          : Math.min(92, Math.max(8, Math.round((rxRate / totalRate) * 100)));
  const ap24 = diag?.nearby24GhzAps ?? 0;
  const ap5 = diag?.nearby5GhzAps ?? 0;
  const apTotal = Math.max(1, ap24 + ap5);

  return (
    <div className="relative flex h-[100dvh] w-full flex-col overflow-hidden bg-[var(--v-bg)]">
      {/* Minimal Vercel Full-Screen Splash Loader */}
      <div
        aria-hidden={!isBooting}
        className={`fixed inset-0 z-50 flex h-[100dvh] w-full flex-col items-center justify-center bg-[var(--v-bg)] transition-opacity duration-300 ${
          isBooting ? 'opacity-100' : 'pointer-events-none opacity-0'
        }`}
      >
        <div className="flex h-14 w-14 items-center justify-center overflow-hidden rounded-2xl border border-[var(--v-border)] bg-[var(--v-surface)]">
          <svg viewBox="0 0 512 512" className="h-full w-full" aria-hidden="true">
            <rect width="512" height="512" fill="#0A0A0C" />
            <g fill="none" stroke="#F5F5F7" strokeLinecap="round">
              <path d="M168 206 A124 124 0 0 1 344 206" strokeWidth="28" strokeOpacity="0.45" />
              <path d="M204 242 A74 74 0 0 1 308 242" strokeWidth="28" />
            </g>
            <rect x="136" y="286" width="240" height="104" rx="28" fill="#F5F5F7" />
            <rect x="168" y="330" width="96" height="16" rx="8" fill="#0A0A0C" fillOpacity="0.18" />
            <circle cx="326" cy="338" r="16" fill="#30D158" />
          </svg>
        </div>
        <div className="mt-4 flex items-center gap-2">
          <span className="text-[17px] font-semibold tracking-[-0.02em] text-[var(--v-fg)]">
            Pocket Router
          </span>
          <span className="font-mono text-[11px] text-[var(--v-muted)]">{APP_VERSION}</span>
        </div>
        <div className="mt-5 h-[2px] w-32 overflow-hidden rounded-full bg-[var(--v-border)]">
          <div className="geist-loader-bar h-full w-1/2 rounded-full bg-[var(--v-fg)]" />
        </div>
        <div className="mt-3 text-[12px] text-[var(--v-muted)]">กำลังเชื่อมต่อระบบเราเตอร์...</div>
      </div>


      {/* Full-Screen Force Update Blocking Overlay (non-dismissible when isForced === true) */}
      {availableUpdate?.isForced && (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="force-update-title"
          className="fixed inset-0 z-50 flex h-[100dvh] w-full flex-col items-center justify-center bg-[var(--v-bg)] px-6 text-center"
        >
          <div className="w-full max-w-sm rounded-xl border border-[var(--v-border-strong)] bg-[var(--v-surface)] p-6">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-[var(--v-fg)] text-[var(--v-bg)]">
              <Download className="h-5 w-5" />
            </div>

            <h2
              id="force-update-title"
              className="mt-4 text-[18px] font-semibold tracking-[-0.02em] text-[var(--v-fg)]"
            >
              จำเป็นต้องอัปเดตเวอร์ชันใหม่
            </h2>

            <div className="mt-2 inline-flex items-center gap-2 rounded-full border border-[var(--v-border)] bg-[var(--v-surface-2)] px-3 py-1 font-mono text-[12px] text-[var(--v-muted)]">
              <span>{APP_VERSION}</span>
              <span>→</span>
              <span className="font-semibold text-[var(--v-fg)]">{availableUpdate.version}</span>
            </div>

            <p className="mt-3 text-[13px] leading-relaxed text-[var(--v-muted)]">
              {availableUpdate.forceReason ??
                availableUpdate.notes ??
                'เวอร์ชันปัจจุบันล้าสมัยแล้ว กรุณาอัปเดตเพื่อใช้งานต่ออย่างปลอดภัย'}
            </p>

            {!isOnline && (
              <div
                role="alert"
                className="mt-3 rounded-lg border border-[var(--v-amber)]/40 bg-[var(--v-amber)]/10 px-3 py-2 text-[12px] text-[var(--v-amber)]"
              >
                อุปกรณ์ออฟไลน์อยู่ กรุณาเชื่อมต่ออินเทอร์เน็ตแล้วแตะปุ่มด้านล่าง
              </div>
            )}

            <button
              type="button"
              autoFocus
              onClick={() => void handleApplyUpdate()}
              disabled={isApplyingUpdate || !isOnline}
              className="geist-btn-primary mt-5 inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-lg px-4 text-[14px] font-semibold disabled:opacity-60"
            >
              <Download className="h-4 w-4" />
              <span>
                {isApplyingUpdate
                  ? 'กำลังดาวน์โหลดและอัปเดต...'
                  : !isOnline
                    ? 'รอการเชื่อมต่ออินเทอร์เน็ต...'
                    : 'อัปเดตทันที'}
              </span>
            </button>
          </div>
        </div>
      )}

      <div
        ref={appShellRef}
        aria-hidden={Boolean(availableUpdate?.isForced)}
        className="flex min-h-0 flex-1 flex-col overflow-hidden"
      >
      {/* Full-Width iOS Translucent Top Bar (max 3 trailing actions, zero title wrap) */}
      <header className="geist-topbar flex w-full shrink-0 items-center justify-between gap-2 pb-2.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[var(--v-border)]">
            <svg viewBox="0 0 512 512" className="h-full w-full" aria-hidden="true">
              <rect width="512" height="512" fill="#0A0A0C" />
              <g fill="none" stroke="#F5F5F7" strokeLinecap="round">
                <path d="M168 206 A124 124 0 0 1 344 206" strokeWidth="30" strokeOpacity="0.45" />
                <path d="M204 242 A74 74 0 0 1 308 242" strokeWidth="30" />
              </g>
              <rect x="136" y="286" width="240" height="104" rx="28" fill="#F5F5F7" />
              <rect x="168" y="330" width="96" height="16" rx="8" fill="#0A0A0C" fillOpacity="0.18" />
              <circle cx="326" cy="338" r="18" fill="#30D158" />
            </svg>
          </div>
          <div className="min-w-0">
            <h1 className="truncate whitespace-nowrap text-[16px] font-semibold leading-tight tracking-[-0.02em] text-[var(--v-fg)]">
              Pocket Router
            </h1>
            <div className="mt-0.5 flex items-center gap-1.5 text-[11px] leading-tight text-[var(--v-muted)]">
              <span className="relative flex h-2 w-2 shrink-0">
                {active && (
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[var(--v-green)] opacity-75" />
                )}
                <span
                  className={`relative inline-flex h-2 w-2 rounded-full ${
                    active ? 'bg-[var(--v-green)]' : 'bg-[var(--v-border-strong)]'
                  }`}
                />
              </span>
              <span className="truncate whitespace-nowrap">
                {otaActive ? 'OTA' : isNativeAndroid() ? 'ในเครื่อง' : 'พรีวิว'} ·{' '}
                <span className="font-mono">{APP_VERSION}</span>
              </span>
            </div>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={handleCycleTheme}
            aria-label="สลับธีมมืดและสว่าง"
            className="geist-btn-secondary flex h-11 w-11 items-center justify-center rounded-xl"
          >
            {themeMode === 'light' ? (
              <Sun className="h-4 w-4" />
            ) : (
              <Moon className="h-4 w-4" />
            )}
          </button>
          <button
            type="button"
            onClick={() => {
              triggerHaptic(8);
              setQrOpen(true);
            }}
            aria-label="แชร์ Wi-Fi QR Code"
            className="geist-btn-secondary flex h-11 w-11 items-center justify-center rounded-xl"
          >
            <QrCode className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => void refresh(true)}
            disabled={isRefreshing}
            aria-label="รีเฟรช"
            className="geist-btn-secondary flex h-11 w-11 items-center justify-center rounded-xl disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${isRefreshing ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </header>

      {/* Full-Screen Scrollable Content Area */}
      <div className="geist-scroll-body flex w-full flex-1 flex-col gap-2.5 overflow-y-auto overscroll-contain py-2.5">
        {/* OTA Patch Update Banner */}
        {availableUpdate && !availableUpdate.isForced && (
          <div
            role="region"
            aria-label="แจ้งเตือนอัปเดตแพตช์"
            className="geist-card flex items-center justify-between gap-3 rounded-xl border-[var(--v-border-strong)] bg-[var(--v-surface-2)] px-3.5 py-2.5"
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--v-fg)] text-[var(--v-bg)]">
                <Download className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-[13px] font-semibold leading-snug text-[var(--v-fg)]">
                  <span>มีอัปเดตแพตช์ใหม่</span>
                  <span className="font-mono text-[11px] text-[var(--v-muted)]">{availableUpdate.version}</span>
                </div>
                <div className="truncate text-[12px] text-[var(--v-muted)]">
                  {availableUpdate.notes ?? 'แตะปุ่มเพื่อโหลดแพตช์ล่าสุดทันที'}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void handleApplyUpdate()}
              disabled={isApplyingUpdate}
              className="geist-btn-primary inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-lg px-3.5 text-[12px] font-semibold disabled:opacity-60"
            >
              <span>{isApplyingUpdate ? 'กำลังอัปเดต...' : 'อัปเดตเลย'}</span>
            </button>
          </div>
        )}


        {/* Remote Cloud Monitor Mode Card (when opened via ?monitor=PR-XXXX#token=...) */}
        {remoteTarget && (
          <section className="geist-card rounded-xl border-[var(--v-border-strong)] bg-[var(--v-surface-2)] p-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Cloud className="h-4 w-4 text-[var(--v-green)]" />
                <div>
                  <div className="text-[13px] font-semibold text-[var(--v-fg)]">
                    โหมดดูสถานะระยะไกล · <span className="font-mono">{remoteTarget.routerId}</span>
                  </div>
                  <div className="text-[11px] text-[var(--v-muted)]">
                    {remoteData
                      ? `อัปเดตล่าสุด ${new Date(remoteData.updatedAt).toLocaleTimeString('th-TH')} · ${remoteData.latest.networkType} · แบต ${remoteData.latest.batteryPercent ?? '--'}% · Ping ${remoteData.latest.latencyMs ?? '--'}ms`
                      : 'กำลังรอข้อมูล Heartbeat จากเราเตอร์...'}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  window.location.href = window.location.origin;
                }}
                className="geist-btn-secondary min-h-[44px] shrink-0 rounded-lg px-3 text-[12px] font-medium"
              >
                กลับโหมดเครื่องนี้
              </button>
            </div>
          </section>
        )}

      {/* Permission Banner */}
      {missingPermission && (
        <button
          type="button"
          onClick={() => void handleRequestPermissions()}
          className="flex min-h-[44px] items-center gap-2.5 rounded-xl border border-[var(--v-amber)]/40 bg-[var(--v-amber)]/10 px-3.5 py-2.5 text-left text-[13px] text-[var(--v-amber)]"
        >
          <ShieldAlert className="h-4 w-4 shrink-0" />
          <span className="flex-1 leading-snug">
            อนุญาตสิทธิ์โทรศัพท์และตำแหน่งเพื่อล็อกอ่านซิมเน็ตและย่าน 5G/4G
          </span>
          <span className="shrink-0 font-semibold">อนุญาต</span>
        </button>
      )}

      {/* VIEW 1: OVERVIEW (iOS INSET GROUPED COCKPIT) */}
      {activeNav === 'overview' && (
        <main className="geist-view-enter flex flex-col gap-2.5">
          <div className="flex items-baseline justify-between px-1">
            <h2 className="text-[20px] font-bold leading-tight tracking-[-0.025em] text-[var(--v-fg)]">ภาพรวม</h2>
            <span className="font-mono text-[12px] text-[var(--v-muted)]">
              {snapshot?.networkType ?? 'กำลังเชื่อมต่อ'}
            </span>
          </div>

          {/* Hero Always-On Tile */}
          <section className="geist-card overflow-hidden rounded-2xl p-3.5">

            <div className="mb-2 flex items-center justify-between gap-2">
              <div>
                <div className="flex items-center gap-2 text-[12px] font-medium text-[var(--v-muted)]">
                  <span>โหมดเราเตอร์เปิดค้าง</span>
                  {snapshot?.batteryPercent !== null && snapshot?.batteryPercent !== undefined && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-[var(--v-border)] bg-[var(--v-surface-2)] px-2 py-0.5 font-mono text-[11px] tabular-nums text-[var(--v-fg)]">
                      <BatteryCharging className={`h-3 w-3 ${snapshot.isCharging ? 'text-[var(--v-green)]' : 'text-[var(--v-muted)]'}`} />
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
                className={`flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl px-4 text-[13px] font-semibold transition disabled:opacity-60 ${
                  active
                    ? 'border border-[var(--v-green)]/45 bg-[var(--v-green)]/12 text-[var(--v-green)]'
                    : 'geist-btn-primary'
                }`}
              >
                <Power className="h-4 w-4" />
                <span>{active ? 'ทำงานอยู่' : 'เปิดโหมด'}</span>
              </button>
            </div>

            <div className="overflow-hidden rounded-lg border border-[var(--v-border)] bg-[var(--v-surface-2)]">
              <div className="grid grid-cols-2 divide-x divide-[var(--v-border)]">
                <div className="flex items-center justify-between px-3 py-2">
                  <span className="flex items-center gap-1 text-[12px] text-[var(--v-muted)]">
                    <ArrowDown className="h-3.5 w-3.5 shrink-0 text-[var(--v-green)]" />
                    <span>ดาวน์โหลด</span>
                  </span>
                  <span className="font-mono text-[13px] font-semibold tabular-nums">{formatRate(rxRate)}</span>
                </div>
                <div className="flex items-center justify-between px-3 py-2">
                  <span className="flex items-center gap-1 text-[12px] text-[var(--v-muted)]">
                    <ArrowUp className="h-3.5 w-3.5 shrink-0 text-[var(--v-blue)]" />
                    <span>อัปโหลด</span>
                  </span>
                  <span className="font-mono text-[13px] font-semibold tabular-nums">{formatRate(txRate)}</span>
                </div>
              </div>

              <div className="flex h-[3px] w-full bg-[var(--v-border)]">
                <div
                  className="h-full bg-[var(--v-green)] transition-all duration-500"
                  style={{ width: `${totalRate > 0 ? rxPct : 0}%` }}
                />
                <div
                  className="h-full bg-[var(--v-blue)] transition-all duration-500"
                  style={{ width: `${totalRate > 0 ? 100 - rxPct : 0}%` }}
                />
              </div>

              <div className="flex items-center justify-between border-t border-[var(--v-border)] px-3 py-1.5 text-[12px]">
                <span className="text-[var(--v-muted)]">ใช้ไปรอบนี้</span>
                <span className="font-mono font-semibold tabular-nums text-[var(--v-fg)]">
                  {formatBytes(sessionTotalBytes)}
                </span>
              </div>
            </div>

            <div className="mt-2 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={handleCycleCap}
                className="geist-btn-secondary inline-flex min-h-[44px] items-center rounded-lg px-3 text-[12px] font-medium"
              >
                {dataCapMb > 0 ? `โควต้า ${dataCapMb / 1024} GB (${capProgressPct}%)` : '+ ตั้งโควต้าเตือน'}
              </button>

              <button
                type="button"
                onClick={handleResetSession}
                className="geist-btn-secondary inline-flex min-h-[44px] items-center gap-1.5 rounded-lg px-3 text-[12px] font-medium text-[var(--v-muted)]"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>รีเซ็ตยอด</span>
              </button>
            </div>

            {dataCapMb > 0 && (
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[var(--v-border)]">
                <div
                  className={`h-full transition-all ${
                    capProgressPct >= 90 ? 'bg-[var(--v-red)]' : capProgressPct >= 70 ? 'bg-[var(--v-amber)]' : 'bg-[var(--v-green)]'
                  }`}
                  style={{ width: `${capProgressPct}%` }}
                />
              </div>
            )}
          </section>

          {/* 2-Column Bento Telemetry Grid */}
          <div className="grid grid-cols-2 gap-2.5">
            {/* Bento Left: Cellular RF Tile */}
            <section className="geist-card flex flex-col justify-between rounded-xl p-3">
              <div className="flex items-center justify-between gap-1">
                <span className="flex items-center gap-1 text-[12px] font-medium text-[var(--v-muted)]">
                  <Radio className="h-3.5 w-3.5" />
                  <span>สัญญาณซิม</span>
                </span>
                <SignalBars level={snapshot?.level ?? 0} />
              </div>

              <div className="my-2">
                <div className="truncate font-mono text-[16px] font-semibold leading-snug text-[var(--v-fg)]">
                  {diag?.cellularBand?.split(' ')[0] ?? snapshot?.networkType ?? '—'}
                </div>
                <div className="mt-0.5 font-mono text-[12px] tabular-nums text-[var(--v-muted)]">
                  {snapshot?.dbm != null ? `${snapshot.dbm} dBm` : '-- dBm'} · SINR {diag?.sinrDb ?? '—'}
                </div>
              </div>

              <div className="truncate rounded-lg border border-[var(--v-border)] bg-[var(--v-surface-2)] px-2 py-1 font-mono text-[11px] text-[var(--v-fg)]">
                {snapshot?.dataSimLabel ?? snapshot?.carrierName ?? 'กำลังอ่านซิม'}
              </div>
            </section>

            {/* Bento Right: Watchdog Ping Tile */}
            <section className="geist-card flex flex-col justify-between rounded-xl p-3">
              <div className="flex items-center justify-between gap-1">
                <span className="flex items-center gap-1 text-[12px] font-medium text-[var(--v-muted)]">
                  <Activity className="h-3.5 w-3.5" />
                  <span>ความหน่วง</span>
                </span>
                <span className={`inline-flex items-center gap-1 text-[11px] font-semibold ${probeBadge.textCls}`}>
                  <span className={`h-1.5 w-1.5 rounded-full ${probeBadge.dot}`} />
                  {probeBadge.text}
                </span>
              </div>

              <div className="my-2 flex items-baseline gap-1">
                <span className="font-mono text-[26px] font-semibold leading-none tracking-tight tabular-nums">
                  {probe.latencyMs ?? '--'}
                </span>
                <span className="font-mono text-[12px] text-[var(--v-muted)]">ms</span>
              </div>

              <button
                type="button"
                onClick={() => {
                  const next = !alertEnabled;
                  setAlertEnabled(next);
                  showNotice(next ? 'เปิดเสียง/สั่นเตือนเมื่อเน็ตหลุดหรือหน่วง' : 'ปิดการแจ้งเตือนแล้ว');
                }}
                className={`inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-lg border text-[12px] font-medium ${
                  alertEnabled
                    ? 'border-[var(--v-amber)]/40 bg-[var(--v-amber)]/10 text-[var(--v-amber)]'
                    : 'border-[var(--v-border)] bg-[var(--v-surface-2)] text-[var(--v-muted)]'
                }`}
              >
                {alertEnabled ? <Bell className="h-3.5 w-3.5" /> : <BellOff className="h-3.5 w-3.5" />}
                <span>{alertEnabled ? 'เปิดเสียงเตือน' : 'ปิดเสียงเตือน'}</span>
              </button>
            </section>
          </div>

          {/* Smart Signal & Wi-Fi Spectrum Card */}
          <section className="geist-card rounded-xl p-3">
            <div className="flex items-start gap-2.5 rounded-lg border border-[var(--v-border)] bg-[var(--v-surface-2)] px-3 py-2.5 text-[13px]">
              {diag?.isSlowRisk ? (
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--v-amber)]" />
              ) : (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[var(--v-green)]" />
              )}
              <div className="min-w-0">
                <div className="font-medium leading-snug text-[var(--v-fg)]">{diag?.verdict ?? 'กำลังวิเคราะห์ย่านสัญญาณ...'}</div>
                {diag?.recommendation && (
                  <div className="mt-0.5 text-[12px] leading-snug text-[var(--v-muted)]">{diag.recommendation}</div>
                )}
              </div>
            </div>

            <div className="mt-2.5 flex items-center justify-between text-[12px] text-[var(--v-muted)]">
              <span>Wi-Fi รอบข้าง</span>
              <span className="font-mono text-[11px] tabular-nums">
                2.4G: <strong className="text-[var(--v-fg)]">{ap24}</strong> · 5G:{' '}
                <strong className="text-[var(--v-fg)]">{ap5}</strong> จุด
              </span>
            </div>
            {ap24 + ap5 > 0 && (
              <div className="mt-1.5 flex h-1.5 w-full overflow-hidden rounded-full bg-[var(--v-border)]">
                <div
                  className="h-full bg-[var(--v-amber)] transition-all duration-500"
                  style={{ width: `${Math.round((ap24 / apTotal) * 100)}%` }}
                />
                <div
                  className="h-full bg-[var(--v-blue)] transition-all duration-500"
                  style={{ width: `${Math.round((ap5 / apTotal) * 100)}%` }}
                />
              </div>
            )}
          </section>

          {/* Live Latency Area Chart */}
          <section className="geist-card rounded-xl p-3">
            <div className="mb-2 flex items-center justify-between text-[12px] text-[var(--v-muted)]">
              <span className="font-medium text-[var(--v-fg)]">แนวโน้มความหน่วงอินเทอร์เน็ต</span>
              <span className="font-mono text-[11px]">{snapshot?.networkType ?? '—'}</span>
            </div>
            <LatencySparkline values={pingHistory} />
          </section>

          {/* Quick Jump Strip */}
          <div className="ios-section-label">ทางลัดด่วน</div>
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => {
                triggerHaptic(8);
                setToolTab('speed');
                setActiveNav('tools');
              }}
              className="geist-btn-secondary flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl px-2 text-[12px] font-medium"
            >
              <Gauge className="h-3.5 w-3.5 text-[var(--v-blue)]" />
              <span>วัดสปีด</span>
            </button>
            <button
              type="button"
              onClick={() => {
                triggerHaptic(8);
                setClientTab('nearby');
                setActiveNav('clients');
              }}
              className="geist-btn-secondary flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl px-2 text-[12px] font-medium"
            >
              <Radar className="h-3.5 w-3.5 text-[var(--v-green)]" />
              <span>สแกน Wi-Fi</span>
            </button>
            <button
              type="button"
              onClick={() => {
                triggerHaptic(8);
                setToolTab('security');
                setActiveNav('tools');
              }}
              className="geist-btn-secondary flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl px-2 text-[12px] font-medium"
            >
              <Shield className="h-3.5 w-3.5 text-[var(--v-fg)]" />
              <span>ปลอดภัย {securityAudit.score}</span>
            </button>
          </div>

          {/* Compact Footer Info */}
          <div className="flex items-center justify-center gap-2 pt-0.5 text-[12px] text-[var(--v-muted)]">
            <span>
              อัปเดตล่าสุด{' '}
              <span className="font-mono tabular-nums">
                {new Date(snapshot?.timestamp ?? probe.checkedAt).toLocaleTimeString('th-TH', {
                  hour: '2-digit',
                  minute: '2-digit',
                  second: '2-digit'
                })}
              </span>
            </span>
            <button
              type="button"
              onClick={() => void runPatchCheck(true)}
              disabled={isCheckingUpdate}
              className="min-h-[44px] px-1.5 font-medium text-[var(--v-fg)] underline-offset-4 hover:underline disabled:opacity-50"
            >
              {isCheckingUpdate ? '• กำลังเช็กแพตช์...' : '• เช็กอัปเดต'}
            </button>
          </div>
        </main>
      )}

      {/* VIEW 2: CLIENTS & NEARBY SCANNER (iOS INSET GROUPED + SEGMENTED) */}
      {activeNav === 'clients' && (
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
              onClick={() => {
                triggerHaptic(8);
                setClientTab('hotspot');
              }}
              className="ios-segmented-item flex min-h-[44px] items-center justify-center gap-1.5 font-medium"
            >
              <Users className="h-4 w-4" />
              <span>ในวง Hotspot</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={clientTab === 'nearby'}
              onClick={() => {
                triggerHaptic(8);
                setClientTab('nearby');
              }}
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
                onRefreshRf={() => void refresh(false)}
                onNotice={showNotice}
              />
            ) : (
              <>
            <div className="mb-3 flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <Users className="h-4 w-4 shrink-0 text-[var(--v-fg)]" />
                <h2 className="truncate text-[15px] font-semibold text-[var(--v-fg)]">
                  อุปกรณ์ที่เชื่อมต่อ ({clientsReadable ? scanResult.devices.length : 'ตรวจไม่ได้'})
                </h2>
                {securityAudit.unknownDevices.length > 0 && (
                  <span className="shrink-0 rounded-full border border-[var(--v-red)]/35 bg-[var(--v-red)]/10 px-2 py-0.5 text-[11px] font-semibold text-[var(--v-red)]">
                    แปลกปลอม {securityAudit.unknownDevices.length}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => void handleScanDevices()}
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
                onClick={() => void handleOpenSettings()}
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
                        onClick={() => handleToggleTrust(dev)}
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
              onClick={() => setQrOpen(true)}
              className="geist-btn-secondary min-h-[44px] shrink-0 rounded-xl px-3.5 text-[12px] font-medium"
            >
              เปิด QR
            </button>
          </section>
        </main>
      )}

      {/* VIEW 3: TOOLS (iOS INSET GROUPED + SEGMENTED) */}
      {activeNav === 'tools' && (
        <main className="geist-view-enter flex flex-col gap-3">
          <div className="flex items-baseline justify-between px-1 pt-0.5">
            <h2 className="text-[22px] font-bold tracking-[-0.025em] text-[var(--v-fg)]">เครื่องมือ</h2>
            <span className="font-mono text-[12px] text-[var(--v-muted)]">
              {toolTab === 'cloud' ? 'คลาวด์ซิงก์' : toolTab === 'security' ? `คะแนน ${securityAudit.score}/100` : 'Cloudflare Edge'}
            </span>
          </div>

          <div
            role="tablist"
            aria-label="เครื่องมือคลาวด์ วิเคราะห์ และป้องกัน"
            className="ios-segmented grid-cols-3 text-[12px]"
          >
            <button
              type="button"
              role="tab"
              aria-selected={toolTab === 'cloud'}
              onClick={() => {
                triggerHaptic(8);
                setToolTab('cloud');
              }}
              className="ios-segmented-item flex min-h-[44px] items-center justify-center gap-1 font-medium"
            >
              <Cloud className="h-3.5 w-3.5" />
              <span>คลาวด์</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={toolTab === 'security'}
              onClick={() => {
                triggerHaptic(8);
                setToolTab('security');
              }}
              className="ios-segmented-item relative flex min-h-[44px] items-center justify-center gap-1 font-medium"
            >
              <Shield className="h-3.5 w-3.5" />
              <span>ปลอดภัย</span>
              {securityAudit.status !== 'safe' && (
                <>
                  <span
                    aria-hidden="true"
                    className={`h-1.5 w-1.5 rounded-full ${
                      securityAudit.status === 'alert' ? 'bg-[var(--v-red)]' : 'bg-[var(--v-amber)]'
                    }`}
                  />
                  <span className="sr-only">มีความเสี่ยงความปลอดภัย</span>
                </>
              )}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={toolTab === 'speed'}
              onClick={() => {
                triggerHaptic(8);
                setToolTab('speed');
              }}
              className="ios-segmented-item flex min-h-[44px] items-center justify-center gap-1 font-medium"
            >
              <Gauge className="h-3.5 w-3.5" />
              <span>วัดสปีด</span>
            </button>
          </div>

          <section className="geist-card rounded-2xl p-4">

            {toolTab === 'cloud' ? (
              <CloudServicePanel
                creds={cloudCreds}
                health={serviceHealth}
                lastSyncAt={lastCloudSyncAt}
                isSyncing={isCloudSyncing}
                onToggleSync={(enabled) => {
                  const next = { ...cloudCreds, syncEnabled: enabled };
                  setCloudCreds(next);
                  saveCloudCredentials(next);
                  showNotice(enabled ? 'เปิดซิงก์สถานะขึ้นคลาวด์แล้ว' : 'ปิดซิงก์คลาวด์แล้ว');
                }}
                onSyncNow={() => void pushCloudNow(true)}
                onTestAlert={() => {
                  void sendCloudAlert(cloudCreds, 'test_alert', 'ทดสอบการเชื่อมต่อ Webhook จาก Pocket Router').then((r) => {
                    if (r.delivered) showNotice('ส่งแจ้งเตือน Webhook สำเร็จ');
                    else if (r.reason === 'webhook_not_configured') showNotice('ยังไม่ได้ตั้งค่า ALERT_WEBHOOK_URL บน Vercel');
                    else if (r.reason === 'unknown_router_id') showNotice('ยังไม่ได้ลงทะเบียน Router ID นี้ กรุณากดซิงก์คลาวด์ก่อน');
                    else if (r.reason === 'too_many_requests') showNotice('ส่งแจ้งเตือนถี่เกินไป (Rate Limit) กรุณารอสักครู่');
                    else if (r.reason === 'cooldown_active') showNotice('อยู่ในช่วงพักส่งแจ้งเตือน (Cooldown) กรุณารอสักครู่');
                    else showNotice('ส่งแจ้งเตือนไม่สำเร็จ');
                  });
                }}
                onRotateCredentials={() => {
                  const fresh = createFreshCredentials(cloudCreds.syncEnabled);
                  setCloudCreds(fresh);
                  saveCloudCredentials(fresh);
                  setLastCloudSyncAt(null);
                  showNotice(`สร้างคีย์ใหม่แล้ว (${fresh.routerId})`);
                }}
              />
            ) : toolTab === 'security' ? (
              <SecurityPanel
                audit={securityAudit}
                logs={securityLogs}
                trustedDevices={trustedDevices}
                onClearLogs={() => {
                  clearSecurityLogs();
                  setSecurityLogs([]);
                  showNotice('ล้างบันทึกความปลอดภัยแล้ว');
                }}
                onPasswordGenerated={(_pwd, len) => {
                  setSecurityLogs(appendSecurityLog('info', `สร้างรหัสผ่าน Hotspot ใหม่ (${len} ตัว CSPRNG)`));
                }}
                onMarkPasswordRotated={handleMarkPasswordRotated}
                onTrustDevice={handleToggleTrust}
                onRevokeTrusted={handleRevokeTrusted}
                onOpenHotspotSettings={() => void handleOpenSettings()}
                onOpenQrVault={() => setQrOpen(true)}
              />
            ) : (
              <SpeedTestPanel networkLabel={speedLabel} />
            )}
          </section>
        </main>
      )}

      </div>

      {/* Floating Toast Notice (above bottom nav) */}
      {notice && (
        <div
          role="status"
          aria-live="polite"
          className="geist-toast-anchor geist-toast-enter pointer-events-none fixed left-1/2 z-40 max-w-[92vw] -translate-x-1/2"
        >
          <div className="rounded-lg border border-[var(--v-border-strong)] bg-[var(--v-accent)] px-4 py-2.5 text-center text-[13px] font-medium text-[var(--v-accent-fg)] shadow-lg">
            {notice}
          </div>
        </div>
      )}

      {/* Full-Width Bottom Navigation Bar */}
      <nav
        aria-label="เมนูหลัก"
        className="geist-nav-bar z-30 w-full shrink-0"
      >
        <div className="grid w-full grid-cols-3">
          <button
            type="button"
            onClick={() => { triggerHaptic(8); setActiveNav('overview'); }}
            aria-current={activeNav === 'overview' ? 'page' : undefined}
            className={`relative flex min-h-[50px] flex-col items-center justify-center gap-0.5 text-[12px] font-medium transition ${
              activeNav === 'overview' ? 'text-[var(--v-fg)]' : 'text-[var(--v-muted)]'
            }`}
          >
            {activeNav === 'overview' && (
              <span aria-hidden="true" className="absolute inset-x-6 top-0 h-[1.5px] bg-[var(--v-fg)]" />
            )}
            <LayoutGrid className={`h-[18px] w-[18px] ${activeNav === 'overview' ? 'stroke-[2.1]' : 'stroke-[1.6]'}`} />
            <span>ภาพรวม</span>
          </button>

          <button
            type="button"
            onClick={() => { triggerHaptic(8); setActiveNav('clients'); }}
            aria-current={activeNav === 'clients' ? 'page' : undefined}
            className={`relative flex min-h-[50px] flex-col items-center justify-center gap-0.5 text-[12px] font-medium transition ${
              activeNav === 'clients' ? 'text-[var(--v-fg)]' : 'text-[var(--v-muted)]'
            }`}
          >
            {activeNav === 'clients' && (
              <span aria-hidden="true" className="absolute inset-x-6 top-0 h-[1.5px] bg-[var(--v-fg)]" />
            )}
            <div className="relative">
              <Users className={`h-[18px] w-[18px] ${activeNav === 'clients' ? 'stroke-[2.1]' : 'stroke-[1.6]'}`} />
              {securityAudit.unknownDevices.length > 0 && (
                <>
                  <span
                    aria-hidden="true"
                    className="absolute -right-1.5 -top-1 h-2 w-2 rounded-full bg-[var(--v-red)] ring-2 ring-[var(--v-bg)]"
                  />
                  <span className="sr-only">พบอุปกรณ์แปลกปลอม</span>
                </>
              )}
            </div>
            <span>อุปกรณ์</span>
          </button>

          <button
            type="button"
            onClick={() => { triggerHaptic(8); setActiveNav('tools'); }}
            aria-current={activeNav === 'tools' ? 'page' : undefined}
            className={`relative flex min-h-[50px] flex-col items-center justify-center gap-0.5 text-[12px] font-medium transition ${
              activeNav === 'tools' ? 'text-[var(--v-fg)]' : 'text-[var(--v-muted)]'
            }`}
          >
            {activeNav === 'tools' && (
              <span aria-hidden="true" className="absolute inset-x-6 top-0 h-[1.5px] bg-[var(--v-fg)]" />
            )}
            <div className="relative">
              <Shield className={`h-[18px] w-[18px] ${activeNav === 'tools' ? 'stroke-[2.1]' : 'stroke-[1.6]'}`} />
              {securityAudit.status !== 'safe' && (
                <>
                  <span
                    aria-hidden="true"
                    className={`absolute -right-1.5 -top-1 h-2 w-2 rounded-full ring-2 ring-[var(--v-bg)] ${
                      securityAudit.status === 'alert' ? 'bg-[var(--v-red)]' : 'bg-[var(--v-amber)]'
                    }`}
                  />
                  <span className="sr-only">มีการแจ้งเตือนความปลอดภัย</span>
                </>
              )}
            </div>
            <span>เครื่องมือ</span>
          </button>
        </div>
      </nav>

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
    </div>
  );
}
