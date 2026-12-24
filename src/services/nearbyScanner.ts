import { PocketRouter, isNativeAndroid } from '../plugins/pocketRouter';
import type { NearbyDevice } from '../types/router';

const NEARBY_HISTORY_KEY = 'pocket_router_nearby_devices_v1';
const NEARBY_KNOWN_KEY = 'pocket_router_nearby_known_v1';
const MAX_NEARBY_ITEMS = 40;

function isWifiNearbyDevice(item: unknown): item is NearbyDevice {
  if (!item || typeof item !== 'object') return false;
  const d = item as Partial<NearbyDevice>;
  return (
    typeof d.id === 'string' &&
    typeof d.name === 'string' &&
    (d.kind === 'wifi_24' || d.kind === 'wifi_5')
  );
}

export function loadNearbyDevices(): NearbyDevice[] {
  try {
    const raw = localStorage.getItem(NEARBY_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed)
      ? parsed.filter(isWifiNearbyDevice).slice(0, MAX_NEARBY_ITEMS)
      : [];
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
    .sort((a, b) => (b.rssiDbm ?? -120) - (a.rssiDbm ?? -120))
    .slice(0, MAX_NEARBY_ITEMS);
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
    const list = Array.isArray(res.devices) ? res.devices.filter(isWifiNearbyDevice) : [];
    return {
      devices: list,
      supported: true,
      note: res.note
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err ?? '');
    const isUnimplemented = /unimplemented|not implemented/i.test(msg);
    return {
      devices: [],
      supported: !isNativeAndroid(),
      note: isNativeAndroid()
        ? isUnimplemented
          ? 'APK ที่ติดตั้งยังไม่รองรับรายชื่อ SSID (ติดตั้ง APK ตัวใหม่จาก GitHub Actions 1 ครั้ง)'
          : `สแกน Wi-Fi ไม่สำเร็จ: ${msg || 'เกิดข้อผิดพลาดฝั่ง Android'}`
        : 'สแกน Wi-Fi รอบข้างไม่สำเร็จ'
    };
  }
}
