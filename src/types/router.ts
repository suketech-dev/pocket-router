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

export interface SimSlotSummary {
  slotIndex: number; // 1-based (SIM 1, SIM 2)
  displayName: string;
  carrierName: string;
  isDataSim: boolean;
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
  cellularBand: string | null;
  rsrqDb: number | null;
  sinrDb: number | null;
  nearby24GhzAps: number;
  nearby5GhzAps: number;
  isSlowRisk: boolean;
  verdict: string;
  recommendation: string;
}

export interface RouterSnapshot {
  connected: boolean;
  validatedInternet: boolean;
  transport: ConnectionTransport;
  networkType: string;
  carrierName: string | null;
  /** 1-based slot of the active Mobile Data SIM (e.g. 1 = SIM 1, 2 = SIM 2) */
  dataSimSlot: number | null;
  /** Friendly label of the active Mobile Data SIM (e.g. "SIM 1 • GOMO") */
  dataSimLabel: string | null;
  /** All active SIMs detected on the device */
  simSlots: SimSlotSummary[];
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

export type NearbyDeviceKind = 'bluetooth' | 'wifi_24' | 'wifi_5';

export interface NearbyDevice {
  id: string;
  name: string;
  kind: NearbyDeviceKind;
  rssiDbm: number | null;
  detail: string;
  seenAt: number;
  source: 'web_bluetooth' | 'native_wifi' | 'native_ble';
}

export interface NearbyScanResult {
  devices: NearbyDevice[];
  scannedAt: number;
  note?: string;
}
