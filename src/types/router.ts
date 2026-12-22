export type ConnectionTransport = 'CELLULAR' | 'WIFI' | 'ETHERNET' | 'NONE';
export type SignalQuality = 'excellent' | 'good' | 'fair' | 'poor' | 'none';
export type PermissionState = 'granted' | 'denied' | 'prompt';

export interface PermissionStatusResult {
  phoneState: PermissionState;
  location: PermissionState;
  notifications: PermissionState;
}

export interface NetworkInterfaceInfo {
  name: string;
  ipv4: string;
  isHotspotLike: boolean;
}

export interface RouterSnapshot {
  connected: boolean;
  validatedInternet: boolean;
  transport: ConnectionTransport;
  networkType: string;
  carrierName: string | null;
  dbm: number | null;
  level: number;
  quality: SignalQuality;
  frequencyMhz: number | null;
  /** Real-time byte counters from Android TrafficStats */
  totalRxBytes: number;
  totalTxBytes: number;
  /** Active IPv4 network interfaces (e.g. swlan0 / ap0 / wlan0 / rmnet_data) */
  interfaces: NetworkInterfaceInfo[];
  /** Best-effort IP/client entries readable from /proc/net/arp (0 when restricted on Android 10+) */
  detectedClients: number;
  clientListRestricted: boolean;
  /** Keep-alive Foreground Service state */
  keepAliveActive: boolean;
  keepAliveStartedAt: number | null;
  /** Battery level % & charging state for unattended router safety */
  batteryPercent: number | null;
  isCharging: boolean;
  isNative: boolean;
  timestamp: number;
}

export type ProbeStatus = 'online' | 'high_latency' | 'offline' | 'checking';

export interface ProbeResult {
  status: ProbeStatus;
  latencyMs: number | null;
  checkedAt: number;
  error?: string;
}

export interface WifiQrConfig {
  ssid: string;
  password: string;
  encryption: 'WPA' | 'nopass';
}
