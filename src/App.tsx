import React, { useCallback, useEffect, useState } from 'react';
import { supabase } from './lib/supabase';
import { ensureLocalSeedData, fullSync, subscribeTimerRealtime } from './lib/sync';
import { AuthGate } from './components/AuthGate';
import { DashboardModule } from './modules/DashboardModule';
import { TasksModule } from './modules/TasksModule';
import { ProjectsModule } from './modules/ProjectsModule';
import { TimeTrackerModule } from './modules/TimeTrackerModule';
import { DayTrackerModule } from './modules/DayTrackerModule';
import { FinancesModule } from './modules/FinancesModule';
import { MoodModule } from './modules/MoodModule';
import { WishlistModule } from './modules/WishlistModule';
import { InventoryModule, NutritionModule, ReadingModule, CorrelationsModule } from './modules/OtherModules';
import type { TabKey } from './types/models';
import type { ShellProps } from './types/shell';

export const App: React.FC = () => {
  const [sessionReady, setSessionReady] = useState(false);
  const [authenticated, setAuthenticated] = useState(false);
  const [localOnly, setLocalOnly] = useState(false);
  const [activeTab, setActiveTab] = useState<TabKey>('dashboard');
  const [syncing, setSyncing] = useState(false);

  const runSync = useCallback(async () => {
    if (localOnly || !supabase) return;
    setSyncing(true);
    try {
      await fullSync();
    } catch (error) {
      console.error(error);
      alert(error instanceof Error ? error.message : 'Ошибка синхронизации');
    } finally {
      setSyncing(false);
    }
  }, [localOnly]);

  useEffect(() => {
    if (!supabase) {
      setSessionReady(true);
      return;
    }
    supabase.auth.getSession().then(({ data }) => {
      setAuthenticated(Boolean(data.session));
      setSessionReady(true);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_ev, sess) => {
      setAuthenticated(Boolean(sess));
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!authenticated || localOnly) return;
    runSync();
    const unsubRealtime = subscribeTimerRealtime();
    const onOnline = () => runSync();
    window.addEventListener('online', onOnline);
    return () => {
      unsubRealtime();
      window.removeEventListener('online', onOnline);
    };
  }, [authenticated, localOnly, runSync]);

  if (!sessionReady) {
    return <div className="min-h-screen flex items-center justify-center text-xs font-mono">Загрузка LifeOS 2.0...</div>;
  }

  if (!authenticated && !localOnly) {
    return <AuthGate onLocalMode={() => { void ensureLocalSeedData().then(() => setLocalOnly(true)).catch(error => alert(String(error))); }} />;
  }

  const shell: ShellProps = {
    activeTab,
    onSelectTab: setActiveTab,
    syncing,
    onManualSync: runSync,
    onSignOut: supabase && authenticated ? () => supabase?.auth.signOut() : undefined,
  };

  switch (activeTab) {
    case 'tasks':
      return <TasksModule shell={shell} />;
    case 'projects':
      return <ProjectsModule shell={shell} kind="project" />;
    case 'microspheres':
      return <ProjectsModule shell={shell} kind="microsphere" />;
    case 'time':
      return <TimeTrackerModule shell={shell} />;
    case 'day':
      return <DayTrackerModule shell={shell} />;
    case 'finances':
      return <FinancesModule shell={shell} />;
    case 'mood':
      return <MoodModule shell={shell} />;
    case 'wishlist':
      return <WishlistModule shell={shell} />;
    case 'inventory':
      return <InventoryModule shell={shell} />;
    case 'consumables':
      return <InventoryModule shell={shell} consumablesOnly />;
    case 'food_diary':
      return <NutritionModule shell={shell} sub="diary" />;
    case 'food_stock':
      return <NutritionModule shell={shell} sub="stock" />;
    case 'products':
      return <NutritionModule shell={shell} sub="products" />;
    case 'reading':
      return <ReadingModule shell={shell} />;
    case 'correlations':
      return <CorrelationsModule shell={shell} />;
    default:
      return <DashboardModule shell={shell} />;
  }
};

export default App;
