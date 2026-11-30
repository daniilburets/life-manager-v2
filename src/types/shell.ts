import type { TabKey } from './models';

export interface ShellProps {
  activeTab: TabKey;
  onSelectTab: (tab: TabKey) => void;
  syncing: boolean;
  localOnly?: boolean;
  syncError?: string;
  onManualSync: () => void;
  onSignOut?: () => void;
}
