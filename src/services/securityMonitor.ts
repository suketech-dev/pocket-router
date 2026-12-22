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
  detail: string;
}

export interface SecurityAudit {
  score: number;
  status: 'safe' | 'warning' | 'alert';
  unknownDevices: ConnectedDevice[];
  checks: SecurityCheckItem[];
}

const TRUSTED_KEY = 'pocket_router_trusted_devices_v1';
const LOG_KEY = 'pocket_router_security_log_v1';
const VAULT_KEY = 'pocket_router_qr_vault_v1';
const MAX_LOGS = 20;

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
 * Cryptographically secure password generator using Web Crypto API (CSPRNG).
 */
export function generateStrongPassword(length = 16): string {
  const charset = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%&*';
  const bytes = new Uint32Array(length);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += charset[bytes[i] % charset.length];
  }
  return out;
}

export function isStrongPassword(password: string): boolean {
  if (password.length < 12) return false;
  const hasUpper = /[A-Z]/.test(password);
  const hasLower = /[a-z]/.test(password);
  const hasDigit = /\d/.test(password);
  return hasUpper && hasLower && hasDigit;
}

export function computeSecurityAudit(
  scannedDevices: ConnectedDevice[],
  trustedList: TrustedDevice[],
  qrConfig: WifiQrConfig,
  vaultLocked: boolean
): SecurityAudit {
  const trustedKeys = new Set(trustedList.map((t) => t.key));
  const unknownDevices = scannedDevices.filter((d) => !trustedKeys.has(getDeviceKey(d)));

  const noIntruder = unknownDevices.length === 0;
  const hasEncryptedWifi = qrConfig.encryption === 'WPA';
  const passwordStrong =
    !qrConfig.password || (hasEncryptedWifi && isStrongPassword(qrConfig.password));
  const vaultSafe = vaultLocked || !qrConfig.password;

  const checks: SecurityCheckItem[] = [
    {
      id: 'intruders',
      label: 'อุปกรณ์แปลกปลอม',
      passed: noIntruder,
      detail: noIntruder
        ? scannedDevices.length > 0
          ? `เชื่อถือครบทั้ง ${scannedDevices.length} เครื่อง`
          : 'ยังไม่พบอุปกรณ์แปลกปลอม'
        : `พบ ${unknownDevices.length} เครื่องที่ยังไม่ได้ยืนยัน`
    },
    {
      id: 'encryption',
      label: 'การเข้ารหัส Wi-Fi',
      passed: hasEncryptedWifi && passwordStrong,
      detail: !hasEncryptedWifi
        ? 'เปิด Wi-Fi แบบไม่มีรหัส (เสี่ยงสูง)'
        : passwordStrong
          ? 'WPA2/WPA3 รหัสผ่านแข็งแรง'
          : 'รหัสผ่านสั้นกว่า 12 ตัวอักษรหรือไม่ผสมตัวพิมพ์ใหญ่/เล็ก/ตัวเลข'
    },
    {
      id: 'vault',
      label: 'ล็อกรหัสผ่านในเครื่อง (AES-GCM)',
      passed: vaultSafe,
      detail: vaultLocked
        ? 'เข้ารหัสด้วย PIN (AES-256-GCM)'
        : qrConfig.password
          ? 'เก็บรหัสแบบไม่ล็อก PIN'
          : 'ไม่ได้บันทึกรหัสผ่านไว้'
    }
  ];

  let score = 100;
  if (!noIntruder) score -= 45;
  if (!hasEncryptedWifi) score -= 40;
  else if (!passwordStrong) score -= 20;
  if (!vaultSafe) score -= 15;
  score = Math.max(0, score);

  const status: SecurityAudit['status'] =
    !noIntruder || !hasEncryptedWifi ? 'alert' : score < 85 ? 'warning' : 'safe';

  return { score, status, unknownDevices, checks };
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
