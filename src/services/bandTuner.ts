import type { NearbyDevice, RouterSnapshot } from '../types/router';

export type BandPresetId = 'auto' | 'speed' | 'range' | 'eco';

export interface BandPreset {
  id: BandPresetId;
  label: string;
  subtitle: string;
  targetHotspotBand: '5 GHz' | '2.4 GHz';
  targetNetworkMode: string;
  targetRsrpDbm: number;
  targetSinrDb: number;
  tip: string;
}

export interface ChannelScore {
  channel: number;
  band: '2.4' | '5';
  apCount: number;
  overlapCount: number;
  score: number; // 0 = clean, higher = congested
}

export interface ChannelAnalysis {
  best24: ChannelScore;
  best5: ChannelScore;
  channels24: ChannelScore[];
  channels5: ChannelScore[];
  totalScanned: number;
}

export type CellularFitStatus = 'optimal' | 'ok' | 'weak' | 'unknown';

export interface CellularFitResult {
  status: CellularFitStatus;
  verdict: string;
  detail: string;
  rsrpOk: boolean | null;
  sinrOk: boolean | null;
  recommendedHotspotBand: '5 GHz' | '2.4 GHz';
  recommendedChannel: number;
}

const BAND_PRESET_KEY = 'pocket_router_band_preset_v1';

export const BAND_PRESETS: BandPreset[] = [
  {
    id: 'auto',
    label: 'สมดุล',
    subtitle: 'สลับอัตโนมัติตามสัญญาณ',
    targetHotspotBand: '5 GHz',
    targetNetworkMode: '5G/LTE/3G/2G (Auto)',
    targetRsrpDbm: -100,
    targetSinrDb: 10,
    tip: 'ใช้ 5 GHz เมื่อ 2.4 GHz รอบข้างเกิน 6 AP และคง Auto Network Mode ไว้'
  },
  {
    id: 'speed',
    label: 'ความเร็วสูงสุด',
    subtitle: 'เน้น 5G NR / 5 GHz',
    targetHotspotBand: '5 GHz',
    targetNetworkMode: '5G/LTE Preferred',
    targetRsrpDbm: -92,
    targetSinrDb: 13,
    tip: 'วางเครื่องใกล้หน้าต่างเพื่อจับ n41/n78 และตั้ง Hotspot เป็น 5 GHz ช่องว่างสุด'
  },
  {
    id: 'range',
    label: 'ทะลุทะลวง',
    subtitle: 'เน้นนิ่ง / ระยะไกล',
    targetHotspotBand: '2.4 GHz',
    targetNetworkMode: 'LTE/5G (Auto)',
    targetRsrpDbm: -105,
    targetSinrDb: 6,
    tip: 'เหมาะกับห้องมีผนังหนาหรือต่างจังหวัด ตั้ง Hotspot 2.4 GHz ช่อง 1/6/11 ที่ว่างสุด'
  },
  {
    id: 'eco',
    label: 'ประหยัดแบต',
    subtitle: 'ลดความร้อนเปิดยาว',
    targetHotspotBand: '2.4 GHz',
    targetNetworkMode: 'LTE/3G/2G (ปิด 5G)',
    targetRsrpDbm: -102,
    targetSinrDb: 8,
    tip: 'สลับเป็น LTE เมื่อไม่ได้เน้นสปีดสูง เพื่อลดความร้อนและยืดแบต A55'
  }
];

const CHANNELS_24 = [1, 6, 11] as const;
const CHANNELS_5 = [36, 40, 44, 48, 149, 153, 157, 161] as const;

export function loadBandPreset(): BandPresetId {
  try {
    const raw = window.localStorage.getItem(BAND_PRESET_KEY);
    if (raw === 'auto' || raw === 'speed' || raw === 'range' || raw === 'eco') return raw;
  } catch {
    // ignore storage errors
  }
  return 'auto';
}

export function saveBandPreset(id: BandPresetId): void {
  try {
    window.localStorage.setItem(BAND_PRESET_KEY, id);
  } catch {
    // ignore storage errors
  }
}

export function getBandPreset(id: BandPresetId): BandPreset {
  return BAND_PRESETS.find((p) => p.id === id) ?? BAND_PRESETS[0];
}

export function parseChannelFromDetail(detail: string): number | null {
  const m = /\bCH\s*(\d{1,3})\b/i.exec(detail);
  if (!m) return null;
  const ch = Number(m[1]);
  return Number.isInteger(ch) && ch >= 1 && ch <= 196 ? ch : null;
}

function rssiWeight(rssiDbm: number | null): number {
  if (rssiDbm == null) return 1.0;
  if (rssiDbm >= -60) return 2.2;
  if (rssiDbm >= -72) return 1.5;
  if (rssiDbm >= -82) return 1.0;
  return 0.6;
}

export function analyzeWifiChannels(devices: NearbyDevice[]): ChannelAnalysis {
  const map24: Record<number, { apCount: number; overlapCount: number; score: number }> = {};
  for (const c of CHANNELS_24) map24[c] = { apCount: 0, overlapCount: 0, score: 0 };

  const map5: Record<number, { apCount: number; overlapCount: number; score: number }> = {};
  for (const c of CHANNELS_5) map5[c] = { apCount: 0, overlapCount: 0, score: 0 };

  let totalScanned = 0;

  for (const dev of devices) {
    const ch = parseChannelFromDetail(dev.detail);
    if (ch == null) continue;
    totalScanned += 1;
    const w = rssiWeight(dev.rssiDbm);

    if (dev.kind === 'wifi_24' || (ch >= 1 && ch <= 14)) {
      for (const target of CHANNELS_24) {
        const diff = Math.abs(ch - target);
        if (diff === 0) {
          map24[target].apCount += 1;
          map24[target].score += Math.round(w * 10);
        } else if (diff <= 4) {
          map24[target].overlapCount += 1;
          map24[target].score += Math.round(w * (5 - diff) * 1.6);
        }
      }
    } else if (dev.kind === 'wifi_5' || ch >= 36) {
      if (map5[ch]) {
        map5[ch].apCount += 1;
        map5[ch].score += Math.round(w * 10);
      } else {
        for (const target of CHANNELS_5) {
          if (Math.abs(ch - target) <= 2) {
            map5[target].overlapCount += 1;
            map5[target].score += Math.round(w * 5);
          }
        }
      }
    }
  }

  const channels24: ChannelScore[] = CHANNELS_24.map((c) => ({
    channel: c,
    band: '2.4',
    ...map24[c]
  }));

  const channels5: ChannelScore[] = CHANNELS_5.map((c) => ({
    channel: c,
    band: '5',
    ...map5[c]
  }));

  const best24 = [...channels24].sort((a, b) => a.score - b.score || a.channel - b.channel)[0];
  const best5 = [...channels5].sort((a, b) => a.score - b.score || b.channel - a.channel)[0];

  return { best24, best5, channels24, channels5, totalScanned };
}

export function evaluateCellularFit(
  snapshot: RouterSnapshot | null,
  preset: BandPreset,
  analysis: ChannelAnalysis
): CellularFitResult {
  const diag = snapshot?.bandDiagnosis;
  const dbm = snapshot?.dbm ?? null;
  const sinr = diag?.sinrDb ?? null;
  const ap24 = diag?.nearby24GhzAps ?? 0;

  const recommendedHotspotBand: '5 GHz' | '2.4 GHz' =
    preset.id === 'auto'
      ? ap24 >= 6
        ? '5 GHz'
        : '2.4 GHz'
      : preset.targetHotspotBand;

  const recommendedChannel =
    recommendedHotspotBand === '5 GHz' ? analysis.best5.channel : analysis.best24.channel;

  if (!snapshot || !snapshot.connected || dbm == null) {
    return {
      status: 'unknown',
      verdict: 'ยังอ่านค่าคลื่นซิมไม่ได้',
      detail: 'รอเชื่อมต่อเครือข่ายมือถือหรือตรวจสอบสิทธิ์ตำแหน่งบนเครื่อง',
      rsrpOk: null,
      sinrOk: null,
      recommendedHotspotBand,
      recommendedChannel
    };
  }

  const rsrpOk = dbm >= preset.targetRsrpDbm;
  const sinrOk = sinr != null ? sinr >= preset.targetSinrDb : null;

  if (rsrpOk && (sinrOk === true || sinrOk === null)) {
    return {
      status: 'optimal',
      verdict: `เหมาะกับโปรไฟล์ "${preset.label}"`,
      detail: `RSRP ${dbm} dBm${sinr != null ? ` · SINR ${sinr} dB` : ''} ผ่านเกณฑ์ ตั้ง Hotspot เป็น ${recommendedHotspotBand} (CH ${recommendedChannel})`,
      rsrpOk,
      sinrOk,
      recommendedHotspotBand,
      recommendedChannel
    };
  }

  if (rsrpOk || sinrOk === true) {
    return {
      status: 'ok',
      verdict: `ใช้งานได้ แต่ยังไม่สุดสำหรับ "${preset.label}"`,
      detail: !rsrpOk
        ? `ความแรงสัญญาณ (${dbm} dBm) ต่ำกว่าเป้า ${preset.targetRsrpDbm} dBm ลองขยับเครื่องใกล้หน้าต่าง`
        : `คุณภาพคลื่น SINR (${sinr} dB) ต่ำกว่าเป้า ${preset.targetSinrDb} dB อาจมีสัญญาณกวน`,
      rsrpOk,
      sinrOk,
      recommendedHotspotBand,
      recommendedChannel
    };
  }

  return {
    status: 'weak',
    verdict: `สัญญาณอ่อนกว่าเป้า "${preset.label}"`,
    detail: `RSRP ${dbm} dBm${sinr != null ? ` · SINR ${sinr} dB` : ''} แนะนำสลับเป็นโปรไฟล์ "ทะลุทะลวง" หรือย้ายจุดวางเครื่อง`,
    rsrpOk,
    sinrOk,
    recommendedHotspotBand,
    recommendedChannel
  };
}
