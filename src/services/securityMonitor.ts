import type { ConnectedDevice, WifiQrConfig } from '../types/router';

export interface TrustedDevice {
  key: string; // mac (preferred) or ip
  ip: string;
  mac: string | null;
  label: string;
  trustedAt: number;
}

export interface SecurityLogEntry {
  id: string;
  timestamp: number;
  level: 'info' | 'warn' | 'alert';
  message: string;
}

export interface SecurityCheckItem {
  id: string;
  label: string;
  passed: boolean;
  severity: 'ok' | 'warn' | 'alert' | 'unknown';
  detail: string;
}

export interface SecurityAudit {
  score: number;
  status: 'safe' | 'warning' | 'alert';
  clientsStatus: 'ok' | 'unreadable' | 'intruder';
  unknownDevices: ConnectedDevice[];
  checks: SecurityCheckItem[];
  daysSinceRotation: number | null;
}

export interface NetworkPrivacyReport {
  checkedAt: number;
  publicIp: string | null;
  country: string | null;
  city: string | null;
  asn: string | null;
  colo: string | null;
  tlsActive: boolean;
  error?: string;
}

export type PasswordLength = 12 | 16 | 20 | 24;

const TRUSTED_KEY = 'pocket_router_trusted_devices_v1';
const LOG_KEY = 'pocket_router_security_log_v1';
const VAULT_KEY = 'pocket_router_qr_vault_v1';
const ROTATION_KEY = 'pocket_router_pwd_rotated_at_v1';
const MAX_LOGS = 40;
const ROTATION_MAX_DAYS = 30;

const UPPER_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const LOWER_CHARS = 'abcdefghijkmnopqrstuvwxyz';
const DIGIT_CHARS = '23456789';
const SYMBOL_CHARS = '!@#$%&*';
const ALL_CHARS = UPPER_CHARS + LOWER_CHARS + DIGIT_CHARS + SYMBOL_CHARS;

export function getDeviceKey(dev: Pick<ConnectedDevice, 'mac' | 'ip'>): string {
  return dev.mac ? `mac:${dev.mac.toLowerCase()}` : `ip:${dev.ip}`;
}

export function loadTrustedDevices(): TrustedDevice[] {
  try {
    const raw = localStorage.getItem(TRUSTED_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as TrustedDevice[]) : [];
  } catch {
    return [];
  }
}

export function saveTrustedDevices(list: TrustedDevice[]): void {
  try {
    localStorage.setItem(TRUSTED_KEY, JSON.stringify(list));
  } catch {
    // ignore storage errors
  }
}

export function renameTrustedDevice(
  list: TrustedDevice[],
  key: string,
  label: string
): TrustedDevice[] {
  const cleaned = label.trim().slice(0, 32);
  if (!cleaned) return list;
  const next = list.map((item) => (item.key === key ? { ...item, label: cleaned } : item));
  saveTrustedDevices(next);
  return next;
}

export function loadPasswordRotatedAt(): number | null {
  try {
    const raw = localStorage.getItem(ROTATION_KEY);
    if (!raw) return null;
    const n = Number(raw);
    return Number.isFinite(n) && n > 0 ? n : null;
  } catch {
    return null;
  }
}

export function markPasswordRotated(ts = Date.now()): number {
  try {
    localStorage.setItem(ROTATION_KEY, String(ts));
  } catch {
    // ignore
  }
  return ts;
}

export function loadSecurityLogs(): SecurityLogEntry[] {
  try {
    const raw = localStorage.getItem(LOG_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SecurityLogEntry[]).slice(0, MAX_LOGS) : [];
  } catch {
    return [];
  }
}

export function appendSecurityLog(
  level: SecurityLogEntry['level'],
  message: string
): SecurityLogEntry[] {
  const entry: SecurityLogEntry = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: Date.now(),
    level,
    message
  };
  const next = [entry, ...loadSecurityLogs()].slice(0, MAX_LOGS);
  try {
    localStorage.setItem(LOG_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

export function clearSecurityLogs(): void {
  try {
    localStorage.removeItem(LOG_KEY);
  } catch {
    // ignore
  }
}

/**
 * Unbiased uniform random integer in [0, maxExclusive) using rejection sampling over Web Crypto CSPRNG.
 */
function randomIntUnbiased(maxExclusive: number): number {
  const limit = Math.floor(0x1_0000_0000 / maxExclusive) * maxExclusive;
  const buf = new Uint32Array(1);
  while (true) {
    crypto.getRandomValues(buf);
    if (buf[0] < limit) {
      return buf[0] % maxExclusive;
    }
  }
}

/**
 * Cryptographically secure password generator using Web Crypto CSPRNG with rejection sampling
 * and guaranteed coverage of uppercase, lowercase, digit, and symbol classes.
 */
export function generateStrongPassword(length: PasswordLength | number = 16): string {
  const safeLen = Math.max(12, Math.min(64, Math.floor(length)));
  const chars: string[] = [
    UPPER_CHARS[randomIntUnbiased(UPPER_CHARS.length)],
    LOWER_CHARS[randomIntUnbiased(LOWER_CHARS.length)],
    DIGIT_CHARS[randomIntUnbiased(DIGIT_CHARS.length)],
    SYMBOL_CHARS[randomIntUnbiased(SYMBOL_CHARS.length)]
  ];

  for (let i = chars.length; i < safeLen; i++) {
    chars.push(ALL_CHARS[randomIntUnbiased(ALL_CHARS.length)]);
  }

  // Fisher-Yates shuffle using unbiased CSPRNG
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomIntUnbiased(i + 1);
    const tmp = chars[i];
    chars[i] = chars[j];
    chars[j] = tmp;
  }
  return chars.join('');
}

export function estimatePasswordEntropyBits(password: string): number {
  if (!password) return 0;
  let pool = 0;
  if (/[a-z]/.test(password)) pool += 26;
  if (/[A-Z]/.test(password)) pool += 26;
  if (/\d/.test(password)) pool += 10;
  if (/[^A-Za-z0-9]/.test(password)) pool += 24;
  if (pool === 0) return 0;
  return Math.round(password.length * Math.log2(pool));
}

export function isStrongPassword(password: string): boolean {
  if (password.length < 12) return false;
  const hasUpper = /[A-Z]/.test(password);
  const hasLower = /[a-z]/.test(password);
  const hasDigit = /\d/.test(password);
  return hasUpper && hasLower && hasDigit;
}

export function hasRevealingSsid(ssid: string): boolean {
  const cleaned = ssid.trim();
  if (!cleaned) return false;
  return /(galaxy|samsung|a55|androidap|iphone|xiaomi|redmi|oppo|vivo|0[689]\d{8})/i.test(cleaned);
}

export function computeSecurityAudit(
  scannedDevices: ConnectedDevice[],
  trustedList: TrustedDevice[],
  qrConfig: WifiQrConfig,
  vaultLocked: boolean,
  lastRotatedAt: number | null = loadPasswordRotatedAt(),
  clientsReadable = true
): SecurityAudit {
  const trustedKeys = new Set(trustedList.map((t) => t.key));
  const unknownDevices = clientsReadable
    ? scannedDevices.filter((d) => !trustedKeys.has(getDeviceKey(d)))
    : [];

  const noIntruder = clientsReadable && unknownDevices.length === 0;
  const clientsStatus: SecurityAudit['clientsStatus'] = !clientsReadable
    ? 'unreadable'
    : unknownDevices.length > 0
      ? 'intruder'
      : 'ok';
  const hasEncryptedWifi = qrConfig.encryption === 'WPA';
  const passwordStrong =
    !qrConfig.password || (hasEncryptedWifi && isStrongPassword(qrConfig.password));
  const vaultSafe = vaultLocked || !qrConfig.password;

  const daysSinceRotation =
    lastRotatedAt != null
      ? Math.max(0, Math.floor((Date.now() - lastRotatedAt) / 86_400_000))
      : null;
  const rotationFresh = daysSinceRotation !== null && daysSinceRotation <= ROTATION_MAX_DAYS;
  const ssidClean = !hasRevealingSsid(qrConfig.ssid);

  const checks: SecurityCheckItem[] = [
    {
      id: 'intruders',
      label: 'อุปกรณ์แปลกปลอมในวง',
      passed: noIntruder,
      severity: !clientsReadable ? 'unknown' : noIntruder ? 'ok' : 'alert',
      detail: !clientsReadable
        ? 'ตรวจไม่ได้ — ไม่สามารถอ่านรายชื่ออุปกรณ์ในวง Hotspot ได้'
        : noIntruder
          ? scannedDevices.length > 0
            ? `เชื่อถือครบทั้ง ${scannedDevices.length} เครื่อง`
            : 'ยังไม่พบอุปกรณ์แปลกปลอม'
          : `พบ ${unknownDevices.length} เครื่องที่ยังไม่ได้ยืนยันในรายการเชื่อถือ`
    },
    {
      id: 'encryption',
      label: 'การเข้ารหัส Wi-Fi',
      passed: hasEncryptedWifi && passwordStrong,
      severity: !hasEncryptedWifi ? 'alert' : passwordStrong ? 'ok' : 'warn',
      detail: !hasEncryptedWifi
        ? 'เปิด Wi-Fi แบบไม่มีรหัสผ่าน (เสี่ยงสูงมาก)'
        : passwordStrong
          ? qrConfig.password
            ? `WPA2/WPA3 แข็งแรง (~${estimatePasswordEntropyBits(qrConfig.password)} bits)`
            : 'WPA2/WPA3 (ตั้งค่าพร้อมใช้งาน)'
          : 'รหัสผ่านสั้นกว่า 12 ตัวอักษรหรือไม่ผสมตัวใหญ่/เล็ก/ตัวเลข'
    },
    {
      id: 'vault',
      label: 'ล็อกรหัสผ่านในเครื่อง (AES-256-GCM)',
      passed: vaultSafe,
      severity: vaultSafe ? 'ok' : 'warn',
      detail: vaultLocked
        ? 'เข้ารหัสด้วย PIN (PBKDF2 120k + AES-256-GCM)'
        : qrConfig.password
          ? 'เก็บไว้ในหน่วยความจำชั่วคราว (ไม่บันทึกลง localStorage) แนะนำล็อกด้วย PIN Vault'
          : 'ไม่ได้เก็บรหัสผ่านแบบเปิดเผยในเครื่อง'
    },
    {
      id: 'rotation',
      label: 'รอบเปลี่ยนรหัสผ่าน (30 วัน)',
      passed: rotationFresh,
      severity: rotationFresh ? 'ok' : 'warn',
      detail:
        daysSinceRotation === null
          ? 'ยังไม่เคยบันทึกรอบเปลี่ยนรหัสผ่าน แนะนำเปลี่ยนทุก 30 วัน'
          : daysSinceRotation <= ROTATION_MAX_DAYS
            ? `เปลี่ยนล่าสุดเมื่อ ${daysSinceRotation === 0 ? 'วันนี้' : `${daysSinceRotation} วันที่แล้ว`}`
            : `ผ่านไปแล้ว ${daysSinceRotation} วัน ควรสุ่มรหัสผ่าน Hotspot ใหม่`
    },
    {
      id: 'ssid_hygiene',
      label: 'ความเป็นส่วนตัวของชื่อ Wi-Fi (SSID)',
      passed: ssidClean,
      severity: ssidClean ? 'ok' : 'warn',
      detail: ssidClean
        ? qrConfig.ssid
          ? `ชื่อ "${qrConfig.ssid}" ไม่เปิดเผยรุ่นเครื่องหรือเบอร์โทร`
          : 'ยังไม่ได้ตั้งชื่อ SSID ในโปรไฟล์ QR'
        : `ชื่อ "${qrConfig.ssid}" เปิดเผยรุ่นเครื่อง/ข้อมูลส่วนตัว แนะนำเปลี่ยนชื่อกลางๆ`
    }
  ];

  let score = 100;
  if (!clientsReadable) score -= 25;
  else if (!noIntruder) score -= 40;
  if (!hasEncryptedWifi) score -= 35;
  else if (!passwordStrong) score -= 18;
  if (!vaultSafe) score -= 12;
  if (!rotationFresh) score -= 8;
  if (!ssidClean) score -= 7;
  score = Math.max(0, score);

  const status: SecurityAudit['status'] =
    (clientsReadable && !noIntruder) || !hasEncryptedWifi
      ? 'alert'
      : !clientsReadable || score < 85
        ? 'warning'
        : 'safe';

  return { score, status, clientsStatus, unknownDevices, checks, daysSinceRotation };
}

/**
 * Lightweight Network Privacy & Public IP inspection using Cloudflare Edge headers (0-byte payload).
 */
export async function checkNetworkPrivacy(timeoutMs = 5000): Promise<NetworkPrivacyReport> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`https://speed.cloudflare.com/__down?bytes=0&t=${Date.now()}`, {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal
    });
    if (!res.ok) {
      return {
        checkedAt: Date.now(),
        publicIp: null,
        country: null,
        city: null,
        asn: null,
        colo: null,
        tlsActive: window.location.protocol === 'https:',
        error: `ตรวจสอบไม่สำเร็จ (HTTP ${res.status})`
      };
    }
    return {
      checkedAt: Date.now(),
      publicIp: res.headers.get('cf-meta-ip'),
      country: res.headers.get('cf-meta-country'),
      city: res.headers.get('cf-meta-city'),
      asn: res.headers.get('cf-meta-asn'),
      colo: res.headers.get('cf-meta-colo'),
      tlsActive: window.location.protocol === 'https:'
    };
  } catch {
    return {
      checkedAt: Date.now(),
      publicIp: null,
      country: null,
      city: null,
      asn: null,
      colo: null,
      tlsActive: window.location.protocol === 'https:',
      error: 'ไม่สามารถตรวจสอบ Public IP ได้ (ออฟไลน์หรือหมดเวลา)'
    };
  } finally {
    window.clearTimeout(timer);
  }
}

/* ---------- Web Crypto AES-256-GCM Vault for Wi-Fi QR Credentials ---------- */

interface EncryptedVaultRecord {
  salt: string;
  iv: string;
  cipher: string;
}

function toBase64(bytes: Uint8Array): string {
  let bin = '';
  bytes.forEach((b) => {
    bin += String.fromCharCode(b);
  });
  return btoa(bin);
}

function fromBase64(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function deriveKey(pin: string, salt: Uint8Array): Promise<CryptoKey> {
  const enc = new TextEncoder();
  const baseKey = await crypto.subtle.importKey('raw', enc.encode(pin), 'PBKDF2', false, [
    'deriveKey'
  ]);
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt.buffer as ArrayBuffer,
      iterations: 120_000,
      hash: 'SHA-256'
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export function hasEncryptedQrVault(): boolean {
  try {
    return Boolean(localStorage.getItem(VAULT_KEY));
  } catch {
    return false;
  }
}

export async function saveEncryptedQrVault(config: WifiQrConfig, pin: string): Promise<void> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(pin, salt);
  const plain = new TextEncoder().encode(JSON.stringify(config));
  const cipherBuf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plain);
  const record: EncryptedVaultRecord = {
    salt: toBase64(salt),
    iv: toBase64(iv),
    cipher: toBase64(new Uint8Array(cipherBuf))
  };
  localStorage.setItem(VAULT_KEY, JSON.stringify(record));
}

export async function unlockEncryptedQrVault(pin: string): Promise<WifiQrConfig> {
  const raw = localStorage.getItem(VAULT_KEY);
  if (!raw) throw new Error('ไม่พบข้อมูลที่เข้ารหัส');
  const record = JSON.parse(raw) as EncryptedVaultRecord;
  const salt = fromBase64(record.salt);
  const iv = fromBase64(record.iv);
  const cipher = fromBase64(record.cipher);
  const key = await deriveKey(pin, salt);
  const plainBuf = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: iv.buffer as ArrayBuffer },
    key,
    cipher.buffer as ArrayBuffer
  );
  const parsed = JSON.parse(new TextDecoder().decode(plainBuf)) as Partial<WifiQrConfig>;
  return {
    ssid: typeof parsed.ssid === 'string' ? parsed.ssid : '',
    password: typeof parsed.password === 'string' ? parsed.password : '',
    encryption: parsed.encryption === 'nopass' ? 'nopass' : 'WPA'
  };
}

export function clearEncryptedQrVault(): void {
  try {
    localStorage.removeItem(VAULT_KEY);
  } catch {
    // ignore
  }
}
