import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Flame,
  Info,
  Radar,
  Radio,
  Signal,
  SlidersHorizontal,
  Wifi
} from 'lucide-react';
import {
  BAND_PRESETS,
  analyzeWifiChannels,
  evaluateCellularFit,
  getBandPreset,
  loadBandPreset,
  saveBandPreset,
  type BandPresetId
} from '../services/bandTuner';
import { loadNearbyDevices } from '../services/nearbyScanner';
import type { RouterSnapshot } from '../types/router';

interface BandTunerPanelProps {
  snapshot: RouterSnapshot | null;
  onOpenHotspotSettings: () => void;
  onOpenNearbyScan: () => void;
  onNotice: (msg: string) => void;
}

export function BandTunerPanel({
  snapshot,
  onOpenHotspotSettings,
  onOpenNearbyScan,
  onNotice
}: BandTunerPanelProps) {
  const [presetId, setPresetId] = useState<BandPresetId>(loadBandPreset);
  const [guideOpen, setGuideOpen] = useState(false);

  const preset = useMemo(() => getBandPreset(presetId), [presetId]);

  const scannedDevices = useMemo(() => loadNearbyDevices(), []);
  const analysis = useMemo(() => analyzeWifiChannels(scannedDevices), [scannedDevices]);
  const fit = useMemo(
    () => evaluateCellularFit(snapshot, preset, analysis),
    [snapshot, preset, analysis]
  );

  const diag = snapshot?.bandDiagnosis;
  const max24 = Math.max(10, ...analysis.channels24.map((c) => c.score));
  const max5 = Math.max(10, ...analysis.channels5.map((c) => c.score));

  const handleSelectPreset = (id: BandPresetId) => {
    setPresetId(id);
    saveBandPreset(id);
    const chosen = getBandPreset(id);
    onNotice(`เปลี่ยนโปรไฟล์เป็น "${chosen.label}" (แนะนำ ${chosen.targetHotspotBand})`);
  };

  const fitTone =
    fit.status === 'optimal'
      ? {
          wrap: 'border-[var(--v-green)]/35 bg-[var(--v-green)]/10',
          icon: <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[var(--v-green)]" />,
          label: 'text-[var(--v-green)]'
        }
      : fit.status === 'weak'
        ? {
            wrap: 'border-[var(--v-red)]/35 bg-[var(--v-red)]/10',
            icon: <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--v-red)]" />,
            label: 'text-[var(--v-red)]'
          }
        : fit.status === 'ok'
          ? {
              wrap: 'border-[var(--v-amber)]/35 bg-[var(--v-amber)]/10',
              icon: <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--v-amber)]" />,
              label: 'text-[var(--v-amber)]'
            }
          : {
              wrap: 'border-[var(--v-border)] bg-[var(--v-surface-2)]',
              icon: <Info className="mt-0.5 h-4 w-4 shrink-0 text-[var(--v-muted)]" />,
              label: 'text-[var(--v-muted)]'
            };

  return (
    <div className="space-y-3.5">
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <SlidersHorizontal className="h-4 w-4 text-[var(--v-fg)]" />
          <h3 className="text-[14px] font-semibold text-[var(--v-fg)]">โหมดปรับแต่งย่านสัญญาณ</h3>
        </div>
        <span className="rounded-md border border-[var(--v-border)] bg-[var(--v-surface-2)] px-2 py-0.5 font-mono text-[11px] text-[var(--v-muted)]">
          Non-Root
        </span>
      </div>

      {/* 2x2 Tuning Profile Selector */}
      <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="เลือกโปรไฟล์ปรับแต่งย่านสัญญาณ">
        {BAND_PRESETS.map((item) => {
          const selected = item.id === presetId;
          return (
            <button
              key={item.id}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => handleSelectPreset(item.id)}
              className={`flex min-h-[56px] flex-col items-start justify-center rounded-xl border px-3 py-2 text-left transition ${
                selected
                  ? 'border-[var(--v-fg)] bg-[var(--v-fg)]/8 text-[var(--v-fg)]'
                  : 'border-[var(--v-border)] bg-[var(--v-surface-2)] text-[var(--v-muted)] hover:border-[var(--v-border-strong)]'
              }`}
            >
              <div className="flex w-full items-center justify-between gap-1">
                <span className="text-[13px] font-semibold text-[var(--v-fg)]">{item.label}</span>
                <span className="font-mono text-[11px] text-[var(--v-muted)]">
                  {item.targetHotspotBand}
                </span>
              </div>
              <span className="mt-0.5 truncate text-[11px] text-[var(--v-muted)]">
                {item.subtitle}
              </span>
            </button>
          );
        })}
      </div>

      {/* Live Cellular RF Verdict */}
      <div className={`rounded-xl border p-3 ${fitTone.wrap}`}>
        <div className="flex items-start gap-2">
          {fitTone.icon}
          <div className="min-w-0 flex-1">
            <div className={`text-[13px] font-semibold leading-snug ${fitTone.label}`}>
              {fit.verdict}
            </div>
            <p className="mt-0.5 text-[12px] leading-snug text-[var(--v-fg)]">{fit.detail}</p>
          </div>
        </div>

        <div className="mt-2.5 grid grid-cols-3 gap-1.5 border-t border-[var(--v-border)]/70 pt-2.5 font-mono text-[11px]">
          <div className="rounded-lg border border-[var(--v-border)] bg-[var(--v-surface)] px-2 py-1.5">
            <div className="text-[var(--v-muted)]">Band</div>
            <div className="truncate font-semibold text-[var(--v-fg)]">
              {diag?.cellularBand?.split(' ')[0] ?? '—'}
            </div>
          </div>
          <div className="rounded-lg border border-[var(--v-border)] bg-[var(--v-surface)] px-2 py-1.5">
            <div className="text-[var(--v-muted)]">RSRP</div>
            <div
              className={`font-semibold tabular-nums ${
                fit.rsrpOk === true
                  ? 'text-[var(--v-green)]'
                  : fit.rsrpOk === false
                    ? 'text-[var(--v-amber)]'
                    : 'text-[var(--v-fg)]'
              }`}
            >
              {snapshot?.dbm != null ? `${snapshot.dbm} dBm` : '—'}
            </div>
          </div>
          <div className="rounded-lg border border-[var(--v-border)] bg-[var(--v-surface)] px-2 py-1.5">
            <div className="text-[var(--v-muted)]">SINR / RSRQ</div>
            <div
              className={`truncate font-semibold tabular-nums ${
                fit.sinrOk === true
                  ? 'text-[var(--v-green)]'
                  : fit.sinrOk === false
                    ? 'text-[var(--v-amber)]'
                    : 'text-[var(--v-fg)]'
              }`}
            >
              {diag?.sinrDb ?? '—'} / {diag?.rsrqDb ?? '—'}
            </div>
          </div>
        </div>
      </div>

      {/* Recommended Hotspot Target */}
      <div className="rounded-xl border border-[var(--v-border)] bg-[var(--v-surface-2)] p-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-[12px] font-semibold text-[var(--v-fg)]">
            <Signal className="h-3.5 w-3.5 text-[var(--v-blue)]" />
            <span>ค่าที่แนะนำสำหรับ {preset.label}</span>
          </div>
          <span className="font-mono text-[11px] font-semibold text-[var(--v-green)]">
            {fit.recommendedHotspotBand} · CH {fit.recommendedChannel}
          </span>
        </div>

        <div className="mt-2 space-y-1.5 text-[12px] text-[var(--v-muted)]">
          <div className="flex items-center justify-between gap-2">
            <span>Network Mode (SIM 1)</span>
            <span className="font-mono text-[11px] text-[var(--v-fg)]">
              {preset.targetNetworkMode}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span>เกณฑ์ RSRP / SINR เป้าหมาย</span>
            <span className="font-mono text-[11px] tabular-nums text-[var(--v-fg)]">
              ≥ {preset.targetRsrpDbm} dBm / ≥ {preset.targetSinrDb} dB
            </span>
          </div>
          <p className="pt-1 text-[11px] leading-snug text-[var(--v-muted)]">{preset.tip}</p>
        </div>
      </div>

      {/* Live Wi-Fi Channel Congestion Analyzer */}
      <div className="rounded-xl border border-[var(--v-border)] bg-[var(--v-surface-2)] p-3">
        <div className="mb-2 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-[12px] font-semibold text-[var(--v-fg)]">
            <Wifi className="h-3.5 w-3.5 text-[var(--v-amber)]" />
            <span>วิเคราะห์ช่องสัญญาณ Wi-Fi</span>
          </div>
          <span className="font-mono text-[11px] text-[var(--v-muted)]">
            {analysis.totalScanned > 0 ? `${analysis.totalScanned} AP ที่สแกน` : 'ยังไม่มีข้อมูลสแกน'}
          </span>
        </div>

        {/* 2.4 GHz Channels (1 / 6 / 11) */}
        <div className="mb-2.5">
          <div className="mb-1 flex items-center justify-between text-[11px] text-[var(--v-muted)]">
            <span className="flex items-center gap-1">
              <Radio className="h-3 w-3" />
              <span>2.4 GHz (แนะนำ CH {analysis.best24.channel})</span>
            </span>
            <span className="font-mono tabular-nums">
              {diag?.nearby24GhzAps ?? 0} จุดรอบข้าง
            </span>
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {analysis.channels24.map((c) => {
              const isBest = c.channel === analysis.best24.channel;
              const pct = Math.min(100, Math.round((c.score / max24) * 100));
              return (
                <div
                  key={c.channel}
                  className={`rounded-lg border px-2 py-1.5 ${
                    isBest
                      ? 'border-[var(--v-green)]/45 bg-[var(--v-green)]/8'
                      : 'border-[var(--v-border)] bg-[var(--v-surface)]'
                  }`}
                >
                  <div className="flex items-center justify-between font-mono text-[11px]">
                    <span className="font-semibold text-[var(--v-fg)]">CH {c.channel}</span>
                    <span className={isBest ? 'text-[var(--v-green)]' : 'text-[var(--v-muted)]'}>
                      {isBest ? 'ว่างสุด' : `${c.apCount}`}
                    </span>
                  </div>
                  <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-[var(--v-border)]">
                    <div
                      className={`h-full transition-all ${
                        isBest ? 'bg-[var(--v-green)]' : c.score >= 20 ? 'bg-[var(--v-amber)]' : 'bg-[var(--v-blue)]'
                      }`}
                      style={{ width: `${c.score === 0 ? 6 : pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* 5 GHz Channels */}
        <div>
          <div className="mb-1 flex items-center justify-between text-[11px] text-[var(--v-muted)]">
            <span className="flex items-center gap-1">
              <Flame className="h-3 w-3" />
              <span>5 GHz (แนะนำ CH {analysis.best5.channel})</span>
            </span>
            <span className="font-mono tabular-nums">
              {diag?.nearby5GhzAps ?? 0} จุดรอบข้าง
            </span>
          </div>
          <div className="grid grid-cols-4 gap-1.5">
            {analysis.channels5.map((c) => {
              const isBest = c.channel === analysis.best5.channel;
              const pct = Math.min(100, Math.round((c.score / max5) * 100));
              return (
                <div
                  key={c.channel}
                  className={`rounded-lg border px-1.5 py-1.5 ${
                    isBest
                      ? 'border-[var(--v-green)]/45 bg-[var(--v-green)]/8'
                      : 'border-[var(--v-border)] bg-[var(--v-surface)]'
                  }`}
                >
                  <div className="flex items-center justify-between font-mono text-[11px]">
                    <span className="font-semibold text-[var(--v-fg)]">{c.channel}</span>
                    <span className={isBest ? 'text-[var(--v-green)]' : 'text-[var(--v-muted)]'}>
                      {c.apCount}
                    </span>
                  </div>
                  <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-[var(--v-border)]">
                    <div
                      className={`h-full ${isBest ? 'bg-[var(--v-green)]' : 'bg-[var(--v-blue)]'}`}
                      style={{ width: `${c.score === 0 ? 8 : pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <button
          type="button"
          onClick={onOpenNearbyScan}
          className="geist-btn-secondary mt-2.5 inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-lg px-3 text-[12px] font-medium"
        >
          <Radar className="h-3.5 w-3.5 text-[var(--v-green)]" />
          <span>ไปหน้าสแกน Wi-Fi เพื่ออัปเดตช่อง</span>
        </button>
      </div>

      {/* Primary Action: Open Samsung Hotspot Settings */}
      <button
        type="button"
        onClick={onOpenHotspotSettings}
        className="geist-btn-primary inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg px-4 text-[13px] font-semibold"
      >
        <ExternalLink className="h-4 w-4" />
        <span>เปิดตั้งค่า Hotspot ({fit.recommendedHotspotBand})</span>
      </button>

      {/* Honest Non-Root Guide */}
      <div className="overflow-hidden rounded-xl border border-[var(--v-border)] bg-[var(--v-surface-2)]">
        <button
          type="button"
          onClick={() => setGuideOpen((v) => !v)}
          className="flex min-h-[44px] w-full items-center justify-between px-3 py-2 text-left text-[12px] font-medium text-[var(--v-fg)]"
        >
          <span>คู่มือสลับย่านบน A55 5G (ไม่ Root)</span>
          {guideOpen ? (
            <ChevronUp className="h-4 w-4 text-[var(--v-muted)]" />
          ) : (
            <ChevronDown className="h-4 w-4 text-[var(--v-muted)]" />
          )}
        </button>
        {guideOpen && (
          <div className="space-y-1.5 border-t border-[var(--v-border)] px-3 py-2.5 text-[12px] leading-relaxed text-[var(--v-muted)]">
            <p>
              Android แบบไม่ Root ไม่อนุญาตให้แอปล็อกคลื่นซิม (เช่น n41/B3) หรือเปลี่ยนย่าน Hotspot
              อัตโนมัติโดยตรง จึงใช้การวิเคราะห์สด + ทางลัดเข้าตั้งค่าเครื่องแทน:
            </p>
            <p>
              <strong className="text-[var(--v-fg)]">1. เปลี่ยนย่าน Hotspot:</strong> กดปุ่มด้านบน →
              Configure → Band → เลือก <span className="font-mono text-[var(--v-fg)]">5 GHz</span> หรือ{' '}
              <span className="font-mono text-[var(--v-fg)]">2.4 GHz</span>
            </p>
            <p>
              <strong className="text-[var(--v-fg)]">2. สลับ 5G / LTE:</strong> Settings → Connections
              → Mobile networks → Network mode → เลือกตามโปรไฟล์ด้านบน
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
