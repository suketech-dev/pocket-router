import { PocketRouter, isNativeAndroid } from '../plugins/pocketRouter';
import type { NearbyDevice } from '../types/router';

const NEARBY_HISTORY_KEY = 'pocket_router_nearby_devices_v1';
const NEARBY_KNOWN_KEY = 'pocket_router_nearby_known_v1';
const MAX_NEARBY_ITEMS = 40;

interface WebBluetoothDeviceLike {
  id: string;
  name?: string;
}

interface WebBluetoothLike {
  requestDevice(options: { acceptAllDevices: boolean }): Promise<WebBluetoothDeviceLike>;
}

function getWebBluetooth(): WebBluetoothLike | null {
  if (typeof navigator === 'undefined') return null;
  const nav = navigator as Navigator & { bluetooth?: WebBluetoothLike };
  return nav.bluetooth ?? null;
}

export function isWebBluetoothSupported(): boolean {
  return getWebBluetooth() !== null;
}

export function loadNearbyDevices(): NearbyDevice[] {
  try {
    const raw = localStorage.getItem(NEARBY_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as NearbyDevice[]).slice(0, MAX_NEARBY_ITEMS) : [];
  } catch {
    return [];
  }
}

export function saveNearbyDevices(list: NearbyDevice[]): void {
  try {
    localStorage.setItem(NEARBY_HISTORY_KEY, JSON.stringify(list.slice(0, MAX_NEARBY_ITEMS)));
  } catch {
    // ignore storage errors
  }
}

export function loadKnownNearbyIds(): string[] {
  try {
    const raw = localStorage.getItem(NEARBY_KNOWN_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function saveKnownNearbyIds(ids: string[]): void {
  try {
    localStorage.setItem(NEARBY_KNOWN_KEY, JSON.stringify(ids));
  } catch {
    // ignore
  }
}

export function mergeNearbyDevices(existing: NearbyDevice[], incoming: NearbyDevice[]): NearbyDevice[] {
  const map = new Map<string, NearbyDevice>();
  for (const item of existing) map.set(item.id, item);
  for (const item of incoming) map.set(item.id, item);
  return Array.from(map.values())
    .sort((a, b) => b.seenAt - a.seenAt)
    .slice(0, MAX_NEARBY_ITEMS);
}

export async function scanBluetoothNearby(): Promise<{
  device?: NearbyDevice;
  cancelled?: boolean;
  error?: string;
}> {
  const bt = getWebBluetooth();
  if (!bt) {
    return {
      error: 'เบราว์เซอร์หรือ WebView นี้ยังไม่รองรับ Web Bluetooth (ใช้สแกนบน Chrome Android ได้)'
    };
  }
  try {
    const picked = await bt.requestDevice({ acceptAllDevices: true });
    const cleanId = picked.id || `ble-${Date.now()}`;
    return {
      device: {
        id: `ble:${cleanId}`,
        name: picked.name?.trim() || 'อุปกรณ์ Bluetooth ไม่ระบุชื่อ',
        kind: 'bluetooth',
        rssiDbm: null,
        detail: `BLE · ID ${cleanId.slice(0, 12)}`,
        seenAt: Date.now(),
        source: 'web_bluetooth'
      }
    };
  } catch (err) {
    const name = err instanceof Error ? err.name : '';
    if (name === 'NotFoundError' || name === 'AbortError') {
      return { cancelled: true };
    }
    return {
      error: 'เปิดสแกน Bluetooth ไม่สำเร็จ กรุณาตรวจสอบว่าเปิด Bluetooth และสิทธิ์ตำแหน่งแล้ว'
    };
  }
}

export async function scanWifiNearby(): Promise<{
  devices: NearbyDevice[];
  supported: boolean;
  note?: string;
}> {
  if (typeof PocketRouter.scanNearbyEnvironment !== 'function') {
    return {
      devices: [],
      supported: false,
      note: 'APK รุ่นที่ติดตั้งยังไม่รองรับรายชื่อ SSID รอบข้าง (ใช้ตัวนับ 2.4G/5G จากระบบหลักแทน)'
    };
  }
  try {
    const res = await PocketRouter.scanNearbyEnvironment();
    return {
      devices: Array.isArray(res.devices) ? res.devices : [],
      supported: true,
      note: res.note
    };
  } catch {
    return {
      devices: [],
      supported: !isNativeAndroid(),
      note: isNativeAndroid()
        ? 'APK ปัจจุบันอ่านได้เฉพาะจำนวนจุด Wi-Fi 2.4G/5G รอบข้าง (หากต้องการรายชื่อ SSID ต้องเพิ่มเมธอดใน APK)'
        : 'สแกน Wi-Fi รอบข้างไม่สำเร็จ'
    };
  }
}
