import { Capacitor, registerPlugin } from '@capacitor/core';
import type {
  ConnectedDevicesResult,
  NearbyScanResult,
  PermissionStatusResult,
  RouterSnapshot
} from '../types/router';

export interface PocketRouterPlugin {
  checkPermissions(): Promise<PermissionStatusResult>;
  requestPermissions(): Promise<PermissionStatusResult>;
  getRouterSnapshot(): Promise<RouterSnapshot>;
  scanConnectedDevices(): Promise<ConnectedDevicesResult>;
  scanNearbyEnvironment?(): Promise<NearbyScanResult>;
  setKeepAlive(options: { enabled: boolean }): Promise<{ active: boolean; startedAt: number | null }>;
  openHotspotSettings(): Promise<{ opened: boolean }>;
}

const NativePocketRouter = registerPlugin<PocketRouterPlugin>('PocketRouter');

let webKeepAlive = false;
let webKeepAliveStart: number | null = null;
let mockRx = 4_200_000;
let mockTx = 1_150_000;

const WebFallbackPocketRouter: PocketRouterPlugin = {
  async checkPermissions() {
    return { phoneState: 'granted', location: 'granted', notifications: 'granted' };
  },
  async requestPermissions() {
    return { phoneState: 'granted', location: 'granted', notifications: 'granted' };
  },
  async getRouterSnapshot(): Promise<RouterSnapshot> {
    mockRx += Math.round(80_000 + Math.random() * 240_000);
    mockTx += Math.round(20_000 + Math.random() * 90_000);
    const online = navigator.onLine;
    return {
      connected: online,
      validatedInternet: online,
      transport: online ? 'CELLULAR' : 'NONE',
      networkType: online ? '5G NR (Preview)' : 'Offline',
      carrierName: online ? 'AIS' : null,
      dataSimSlot: online ? 1 : null,
      dataSimLabel: online ? 'SIM 1 • GOMO (AIS)' : null,
      simSlots: [
        { slotIndex: 1, displayName: 'GOMO', carrierName: 'AIS', isDataSim: true },
        { slotIndex: 2, displayName: 'TRUE', carrierName: 'TRUE-H', isDataSim: false }
      ],
      dbm: online ? -92 : null,
      level: online ? 3 : 0,
      quality: online ? 'good' : 'none',
      frequencyMhz: null,
      totalRxBytes: mockRx,
      totalTxBytes: mockTx,
      interfaces: online ? [{ name: 'swlan0', ipv4: '192.168.43.1', isHotspotLike: true }] : [],
      detectedClients: online ? 2 : 0,
      clientListRestricted: false,
      keepAliveActive: webKeepAlive,
      keepAliveStartedAt: webKeepAliveStart,
      batteryPercent: 62,
      isCharging: false,
      bandDiagnosis: {
        cellularBand: online ? 'n41 (2600 MHz)' : null,
        rsrqDb: online ? -10 : null,
        sinrDb: online ? 14 : null,
        nearby24GhzAps: 11,
        nearby5GhzAps: 3,
        isSlowRisk: true,
        verdict: '2.4 GHz รอบข้างหนาแน่น (11 AP)',
        recommendation: 'ตั้ง Hotspot เป็นย่าน 5 GHz เพื่อหนีสัญญาณกวนและไม่ชน Bluetooth'
      },
      isNative: false,
      timestamp: Date.now()
    };
  },
  async scanConnectedDevices(): Promise<ConnectedDevicesResult> {
    await new Promise((r) => setTimeout(r, 400));
    return {
      hotspotSubnet: '192.168.43.0/24',
      gatewayIp: '192.168.43.1',
      devices: [
        {
          ip: '192.168.43.24',
          hostname: 'MacBook-Air.local',
          mac: null,
          rttMs: 4,
          deviceHint: 'macOS / Laptop',
          source: 'subnet_scan'
        }
      ],
      scannedAt: Date.now()
    };
  },
  async setKeepAlive(options: { enabled: boolean }) {
    webKeepAlive = options.enabled;
    webKeepAliveStart = options.enabled ? Date.now() : null;
    return { active: webKeepAlive, startedAt: webKeepAliveStart };
  },
  async scanNearbyEnvironment(): Promise<NearbyScanResult> {
    await new Promise((r) => setTimeout(r, 350));
    return {
      devices: [
        {
          id: 'wifi:preview-5g',
          name: 'AIS_5G_Home (Preview)',
          kind: 'wifi_5',
          rssiDbm: -58,
          detail: 'CH 149 · 5 GHz · WPA2',
          seenAt: Date.now(),
          source: 'native_wifi'
        },
        {
          id: 'wifi:preview-24g',
          name: 'TRUE_2.4G_Office (Preview)',
          kind: 'wifi_24',
          rssiDbm: -71,
          detail: 'CH 6 · 2.4 GHz · WPA2',
          seenAt: Date.now(),
          source: 'native_wifi'
        }
      ],
      scannedAt: Date.now(),
      note: 'โหมดพรีวิวเว็บ: แสดงข้อมูลตัวอย่าง Wi-Fi รอบข้าง'
    };
  },
  async openHotspotSettings() {
    return { opened: false };
  }
};

export const isNativeAndroid = (): boolean =>
  Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';

export const isLiveOtaOrigin = (): boolean =>
  isNativeAndroid() &&
  typeof window !== 'undefined' &&
  window.location.hostname !== 'localhost' &&
  window.location.hostname !== '127.0.0.1';

export const PocketRouter: PocketRouterPlugin = isNativeAndroid()
  ? NativePocketRouter
  : WebFallbackPocketRouter;
