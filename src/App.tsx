import React, { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { liveQuery } from 'dexie';
import { db } from './lib/db';
import { supabase } from './lib/supabase';
import { ensureLocalSeedData, fullSync, subscribeTimerRealtime, refreshTimerState } from './lib/sync';
import { AuthGate } from './components/AuthGate';
import { DashboardModule } from './modules/DashboardModule';
import { APP_TABS, type TabKey } from './types/models';
import type { ShellProps } from './types/shell';

const NotificationModule = lazy(() => import('./modules/NotificationModule').then(m => ({default:m.NotificationModule})));
const RewardsGallery = lazy(() => import('./modules/RewardsGallery'));

function tabFromUrl(): TabKey {
  return APP_TABS.find(tab => tab.key === new URLSearchParams(window.location.search).get('tab'))?.key ?? 'dashboard';
}

const TasksModule = lazy(() => import('./modules/TasksModule').then(module => ({ default: module.TasksModule })));
const ProjectsModule = lazy(() => import('./modules/ProjectsModule').then(module => ({ default: module.ProjectsModule })));
const TimeTrackerModule = lazy(() => import('./modules/TimeTrackerModule').then(module => ({ default: module.TimeTrackerModule })));
const DayTrackerModule = lazy(() => import('./modules/DayTrackerModule').then(module => ({ default: module.DayTrackerModule })));
const FinancesModule = lazy(() => import('./modules/FinancesModule').then(module => ({ default: module.FinancesModule })));
const MoodModule = lazy(() => import('./modules/MoodModule').then(module => ({ default: module.MoodModule })));
const WishlistModule = lazy(() => import('./modules/WishlistModule').then(module => ({ default: module.WishlistModule })));
const StorageModule = lazy(() => import('./modules/StorageModule').then(module => ({ default: module.StorageModule })));
const InventoryModule = lazy(() => import('./modules/OtherModules').then(module => ({ default: module.InventoryModule })));
const NutritionModule = lazy(() => import('./modules/OtherModules').then(module => ({ default: module.NutritionModule })));
const ReadingModule = lazy(() => import('./modules/OtherModules').then(module => ({ default: module.ReadingModule })));
const CorrelationsModule = lazy(() => import('./modules/OtherModules').then(module => ({ default: module.CorrelationsModule })));


export const App: React.FC = () => {
  const [sessionReady, setSessionReady] = useState(false);
  const [authenticated, setAuthenticated] = useState(false);
  const [localOnly, setLocalOnly] = useState(false);
  const [activeTab, setActiveTab] = useState<TabKey>(tabFromUrl);
  useEffect(() => {
    const onNav=()=>setActiveTab(tabFromUrl());
    window.addEventListener('popstate',onNav);window.addEventListener('pageshow',onNav);
    return()=>{window.removeEventListener('popstate',onNav);window.removeEventListener('pageshow',onNav);};
  },[]);
  const [syncing, setSyncing] = useState(false);
  const [syncError,setSyncError]=useState('');

  const runSync = useCallback(async (manual=false) => {
    if (localOnly || !supabase || !navigator.onLine) return;
    setSyncing(true);
    try {
      await fullSync();setSyncError('');
    } catch (error) {
      console.error(error);
      const message=error instanceof Error?error.message:'Ошибка синхронизации';setSyncError(message);if(manual)alert(message);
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
    let debounce:number|undefined;
    const sync=()=>{void runSync();};
    const timer=()=>{void refreshTimerState().catch(console.warn);};
    const onVisible=()=>{if(document.visibilityState==='visible'){sync();timer();}};
    const queue=liveQuery(()=>db.sync_queue.toArray()).subscribe({next:items=>{
      if(!items.length)return;
      // Retry failures on the periodic poll, not in a tight retry loop.
      if(!items.some(item=>item.retries===0))return;
      window.clearTimeout(debounce);debounce=window.setTimeout(sync,700);
    },error:console.warn});
    sync();timer();
    const unsubRealtime=subscribeTimerRealtime();
    const periodic=window.setInterval(() => {
      if (document.visibilityState === 'visible') sync();
    },30000);
    const timerPoll=window.setInterval(() => {
      if (document.visibilityState === 'visible') timer();
    },5000);
    window.addEventListener('online',onVisible);window.addEventListener('focus',onVisible);
    document.addEventListener('visibilitychange',onVisible);
    return ()=>{queue.unsubscribe();unsubRealtime();window.clearTimeout(debounce);window.clearInterval(periodic);window.clearInterval(timerPoll);window.removeEventListener('online',onVisible);window.removeEventListener('focus',onVisible);document.removeEventListener('visibilitychange',onVisible);};
  }, [authenticated, localOnly, runSync]);

  if (!sessionReady) {
    return <div className="min-h-screen flex items-center justify-center text-xs font-mono">Загрузка LifeOS 2.0...</div>;
  }

  if (!authenticated && !localOnly) {
    return <AuthGate onLocalMode={() => { void ensureLocalSeedData().then(() => setLocalOnly(true)).catch(error => alert(String(error))); }} />;
  }

  const shell: ShellProps = {
    activeTab,
    localOnly,
    onSelectTab: (tab) => {
      setActiveTab(tab);
      const url = new URL(window.location.href);
      if (tab === 'dashboard') url.searchParams.delete('tab');
      else url.searchParams.set('tab', tab);
      if (url.href !== window.location.href) window.history.pushState(null, '', url);
    },
    syncing,
    onManualSync: ()=>void runSync(true),
    syncError,
    onSignOut: supabase && authenticated ? () => supabase?.auth.signOut() : undefined,
  };

  function renderModule() {
    switch (activeTab) {
      case 'notifications':
        return <NotificationModule shell={shell} />;
      case 'rewards':
        return <RewardsGallery shell={shell} />;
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
      case 'storage':
        return <StorageModule shell={shell} />;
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
  }

  return <Suspense fallback={<div role="status" className="p-4 text-xs">Загрузка раздела…</div>}>{renderModule()}</Suspense>;
};

export default App;
