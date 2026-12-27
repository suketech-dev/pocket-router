import { Cloud, Gauge, Shield, SlidersHorizontal } from 'lucide-react';
import { BandTunerPanel } from './BandTunerPanel';
import { CloudServicePanel } from './CloudServicePanel';
import { SecurityPanel } from './SecurityPanel';
import { SpeedTestPanel } from './SpeedTestPanel';
import type { CloudCredentials, ServiceHealth } from '../services/cloudService';
import type {
  PasswordLength,
  SecurityAudit,
  SecurityLogEntry,
  TrustedDevice
} from '../services/securityMonitor';
import type { ConnectedDevice, RouterSnapshot } from '../types/router';

export interface ToolsViewProps {
  toolTab: 'cloud' | 'band' | 'security' | 'speed';
  onChangeToolTab: (tab: 'cloud' | 'band' | 'security' | 'speed') => void;
  snapshot: RouterSnapshot | null;
  cloudCreds: CloudCredentials;
  serviceHealth: ServiceHealth | null;
  lastCloudSyncAt: number | null;
  isCloudSyncing: boolean;
  onToggleSync: (enabled: boolean) => void;
  onSyncNow: () => void;
  onTestAlert: () => void;
  onRotateCredentials: () => void;
  securityAudit: SecurityAudit;
  securityLogs: SecurityLogEntry[];
  trustedDevices: TrustedDevice[];
  onClearLogs: () => void;
  onPasswordGenerated: (pwd: string, len: PasswordLength) => void;
  onMarkPasswordRotated: () => void;
  onTrustDevice: (dev: ConnectedDevice) => void;
  onRenameTrusted: (key: string, label: string) => void;
  onRevokeTrusted: (key: string) => void;
  onOpenHotspotSettings: () => void;
  onOpenNearbyScan: () => void;
  onOpenQrVault: () => void;
  onNotice: (msg: string) => void;
  speedLabel: string;
}

export function ToolsView({
  toolTab,
  onChangeToolTab,
  snapshot,
  cloudCreds,
  serviceHealth,
  lastCloudSyncAt,
  isCloudSyncing,
  onToggleSync,
  onSyncNow,
  onTestAlert,
  onRotateCredentials,
  securityAudit,
  securityLogs,
  trustedDevices,
  onClearLogs,
  onPasswordGenerated,
  onMarkPasswordRotated,
  onTrustDevice,
  onRenameTrusted,
  onRevokeTrusted,
  onOpenHotspotSettings,
  onOpenNearbyScan,
  onOpenQrVault,
  onNotice,
  speedLabel
}: ToolsViewProps) {
  return (
    <main className="geist-view-enter flex flex-col gap-3">
      <div className="flex items-baseline justify-between px-1 pt-0.5">
        <h2 className="text-[22px] font-bold tracking-[-0.025em] text-[var(--v-fg)]">เครื่องมือ</h2>
        <span className="font-mono text-[12px] text-[var(--v-muted)]">
          {toolTab === 'cloud'
            ? 'คลาวด์ซิงก์'
            : toolTab === 'band'
              ? 'ปรับแต่งย่านคลื่น'
              : toolTab === 'security'
                ? `คะแนน ${securityAudit.score}/100`
                : 'Cloudflare Edge'}
        </span>
      </div>

      <div
        role="tablist"
        aria-label="เครื่องมือคลาวด์ ย่านสัญญาณ ป้องกัน และวัดสปีด"
        className="ios-segmented grid-cols-4 text-[11px]"
      >
        <button
          type="button"
          role="tab"
          aria-selected={toolTab === 'cloud'}
          onClick={() => onChangeToolTab('cloud')}
          className="ios-segmented-item flex min-h-[44px] items-center justify-center gap-1 px-1 font-medium"
        >
          <Cloud className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">คลาวด์</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={toolTab === 'band'}
          onClick={() => onChangeToolTab('band')}
          className="ios-segmented-item flex min-h-[44px] items-center justify-center gap-1 px-1 font-medium"
        >
          <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">ย่านคลื่น</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={toolTab === 'security'}
          onClick={() => onChangeToolTab('security')}
          className="ios-segmented-item relative flex min-h-[44px] items-center justify-center gap-1 px-1 font-medium"
        >
          <Shield className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">ปลอดภัย</span>
          {securityAudit.status !== 'safe' && (
            <>
              <span
                aria-hidden="true"
                className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                  securityAudit.status === 'alert' ? 'bg-[var(--v-red)]' : 'bg-[var(--v-amber)]'
                }`}
              />
              <span className="sr-only">มีความเสี่ยงความปลอดภัย</span>
            </>
          )}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={toolTab === 'speed'}
          onClick={() => onChangeToolTab('speed')}
          className="ios-segmented-item flex min-h-[44px] items-center justify-center gap-1 px-1 font-medium"
        >
          <Gauge className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">วัดสปีด</span>
        </button>
      </div>

      <section className="geist-card rounded-2xl p-4">
        {toolTab === 'cloud' ? (
          <CloudServicePanel
            creds={cloudCreds}
            health={serviceHealth}
            lastSyncAt={lastCloudSyncAt}
            isSyncing={isCloudSyncing}
            onToggleSync={onToggleSync}
            onSyncNow={onSyncNow}
            onTestAlert={onTestAlert}
            onRotateCredentials={onRotateCredentials}
          />
        ) : toolTab === 'band' ? (
          <BandTunerPanel
            snapshot={snapshot}
            onOpenHotspotSettings={onOpenHotspotSettings}
            onOpenNearbyScan={onOpenNearbyScan}
            onNotice={onNotice}
          />
        ) : toolTab === 'security' ? (
          <SecurityPanel
            audit={securityAudit}
            logs={securityLogs}
            trustedDevices={trustedDevices}
            onClearLogs={onClearLogs}
            onPasswordGenerated={onPasswordGenerated}
            onMarkPasswordRotated={onMarkPasswordRotated}
            onTrustDevice={onTrustDevice}
            onRenameTrusted={onRenameTrusted}
            onRevokeTrusted={onRevokeTrusted}
            onOpenHotspotSettings={onOpenHotspotSettings}
            onOpenQrVault={onOpenQrVault}
          />
        ) : (
          <SpeedTestPanel networkLabel={speedLabel} />
        )}
      </section>
    </main>
  );
}
