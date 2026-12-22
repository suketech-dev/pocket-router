import { Capacitor, registerPlugin } from '@capacitor/core';
import type { PermissionStatusResult, RouterSnapshot } from '../types/router';

export interface PocketRouterPlugin {
  checkPermissions(): Promise<PermissionStatusResult>;
  requestPermissions(): Promise<PermissionStatusResult>;
  getRouterSnapshot(): Promise<RouterSnapshot>;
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
      carrierName: online ? 'Browser Preview' : null,
      dbm: online ? -78 : null,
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
      batteryPercent: 82,
      isCharging: true,
      isNative: false,
      timestamp: Date.now()
    };
  },
  async setKeepAlive(options: { enabled: boolean }) {
    webKeepAlive = options.enabled;
    webKeepAliveStart = options.enabled ? Date.now() : null;
    return { active: webKeepAlive, startedAt: webKeepAliveStart };
  },
  async openHotspotSettings() {
    return { opened: false };
  }
};

export const isNativeAndroid = (): boolean =>
  Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';

export const PocketRouter: PocketRouterPlugin = isNativeAndroid()
  ? NativePocketRouter
  : WebFallbackPocketRouter;
