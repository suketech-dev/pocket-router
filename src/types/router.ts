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

export interface ConnectedDevice {
  ip: string;
  hostname: string | null;
  mac: string | null;
  rttMs: number;
  deviceHint: string;
  source: 'subnet_scan' | 'arp';
}

export interface ConnectedDevicesResult {
  hotspotSubnet: string | null;
  gatewayIp: string | null;
  devices: ConnectedDevice[];
  scannedAt: number;
  note?: string;
}

export interface BandDiagnosis {
  /** e.g. "n41 (2600 MHz)", "n28 (700 MHz)", "B3 (1800 MHz)" */
  cellularBand: string | null;
  /** Signal quality metric in dB (higher is better; < -12 dB = congested) */
  rsrqDb: number | null;
  /** Signal-to-Noise ratio in dB (< 5 dB = high interference / slow) */
  sinrDb: number | null;
  /** Count of nearby competing Wi-Fi APs on 2.4 GHz */
  nearby24GhzAps: number;
  /** Count of nearby competing Wi-Fi APs on 5 GHz */
  nearby5GhzAps: number;
  /** Whether band/congestion is likely slowing down the connection */
  isSlowRisk: boolean;
  /** Short Thai diagnosis headline */
  verdict: string;
  /** Concrete recommendation in Thai */
  recommendation: string;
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
  totalRxBytes: number;
  totalTxBytes: number;
  interfaces: NetworkInterfaceInfo[];
  detectedClients: number;
  clientListRestricted: boolean;
  keepAliveActive: boolean;
  keepAliveStartedAt: number | null;
  batteryPercent: number | null;
  isCharging: boolean;
  bandDiagnosis: BandDiagnosis;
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
