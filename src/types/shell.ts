import type { TabKey } from './models';

export interface ShellProps {
  activeTab: TabKey;
  onSelectTab: (tab: TabKey) => void;
  syncing: boolean;
  onManualSync: () => void;
  onSignOut?: () => void;
}
