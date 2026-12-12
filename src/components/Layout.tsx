import React, { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Menu, X, RefreshCw, Square, Wifi, WifiOff, LogOut, LayoutDashboard, ListTodo, Clock, Folder, Layers, CalendarDays, Heart, Wallet, Gift, Package, Archive, Utensils, Refrigerator, BookOpen, ChartNoAxesCombined, SlidersHorizontal, Gem, Star, ChevronRight, Bell, Trophy } from 'lucide-react';
import { db, upsertLocal } from '../lib/db';
import { ElapsedTime } from './ElapsedTime';
import { supabase } from '../lib/supabase';
import { SearchSelect } from './SearchSelect';
import { APP_TABS, TabKey, AccountingTime } from '../types/models';

interface LayoutProps {
  activeTab: TabKey;
  onSelectTab: (tab: TabKey) => void;
  sidebarContent: React.ReactNode;
  children: React.ReactNode;
  syncing: boolean;
  syncError?: string;
  onManualSync: () => void;
  onSignOut?: () => void;
}

export const Layout: React.FC<LayoutProps> = ({
  activeTab,
  onSelectTab,
  sidebarContent,
  children,
  syncing,
  syncError,
  onManualSync,
  onSignOut,
}) => {
  const [timerDraft,setTimerDraft]=useState<{id:string;description:string;sphere:string;project:string;start:string}|null>(null);
  const [timerError,setTimerError]=useState('');
  const [timerSaving,setTimerSaving]=useState(false);
  const spheres=useLiveQuery(()=>db.sphere_of_life.filter(s=>!s.is_deleted).sortBy('sort_order'),[],[]);
  const projects=useLiveQuery(()=>db.projects.filter(p=>!p.is_deleted).toArray(),[],[]);
  function openTimer(t:AccountingTime){
    const d=new Date(t.started_at),pad=(n:number)=>String(n).padStart(2,'0');
    setTimerError('');setTimerDraft({id:t.id,description:t.description,sphere:t.sphere_id,project:t.project_id||'',start:d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate())+'T'+pad(d.getHours())+':'+pad(d.getMinutes())+':'+pad(d.getSeconds())});
  }
  async function saveTimer(e:React.FormEvent){
    e.preventDefault();if(!timerDraft||timerSaving)return;
    const start=new Date(timerDraft.start);
    if(!timerDraft.description.trim()||!timerDraft.sphere||!Number.isFinite(start.getTime())||start.getTime()>Date.now()){setTimerError('Проверьте описание, сферу и время начала');return;}
    setTimerSaving(true);
    try{await db.transaction('rw',db.accounting_time,db.sync_queue,async()=>{
      const current=await db.accounting_time.get(timerDraft.id);
      if(!current||current.is_deleted||current.ended_at)throw Error('Таймер уже остановлен или удалён');
      await upsertLocal('accounting_time',{...current,description:timerDraft.description.trim(),sphere_id:timerDraft.sphere,project_id:timerDraft.project||null,started_at:start.toISOString()});
    });setTimerDraft(null);}catch(e){setTimerError(e instanceof Error?e.message:String(e));}finally{setTimerSaving(false);}
  }
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [toolsOpen,setToolsOpen]=useState(true);
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [unread, setUnread] = useState(0);
  const showTools=sidebarContent!==null && sidebarContent!==undefined;
  useEffect(() => {
    if (!onSignOut || !supabase) return;
    const client = supabase;
    let cancelled=false;
    const refresh = async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const {count,error}=await client.from('notifications').select('id',{count:'exact',head:true}).is('read_at',null).is('archived_at',null);
        if (!cancelled&&!error) setUnread(count??0);
      } catch { /* Badge is optional; retain last count until refresh. */ }
    };
    void refresh();
    const interval=window.setInterval(refresh,30000);
    document.addEventListener('visibilitychange',refresh);
    return ()=>{cancelled=true;window.clearInterval(interval);document.removeEventListener('visibilitychange',refresh);};
  }, [Boolean(onSignOut),activeTab]);

  const pendingCount = useLiveQuery(() => db.sync_queue.count(), [], 0);
  const metrics = useLiveQuery(() => db.game_metrics.filter((m) => !m.is_deleted && m.is_active_mvp).toArray(), [], []);
  const accounts = useLiveQuery(() => db.accounts.filter((a) => !a.is_deleted && !a.is_archived).toArray(), [], []);
  const activeTimer = useLiveQuery(
    () => db.accounting_time.filter((t) => !t.is_deleted && !t.ended_at).first(),
    []
  );

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const totalRub = accounts.filter(a=>a.name.trim().toLocaleLowerCase('ru-RU')!=='кредитка (сбер)').reduce((acc, a) => acc + Number(a.balance) * Number(a.fx_rate_to_rub || 1), 0);
  const metricVal = (code: string) => {
    if (code === 'money') return Math.round(totalRub).toLocaleString('ru-RU') + ' ₽';
    const m = metrics.find((x) => x.code === code);
    if (code === 'xp' || code === 'sapphires') return Number(m?.current_value ?? 0).toLocaleString('ru-RU',{minimumFractionDigits:2,maximumFractionDigits:2});
    if (!m) return '0';
    return m.max_value ? `${Math.round(m.current_value)}/${m.max_value}` : String(Math.round(m.current_value));
  };

  async function stopActiveTimer() {
    if(!activeTimer)return;
    await db.transaction('rw',db.accounting_time,db.sync_queue,async()=>{
      const current=await db.accounting_time.get(activeTimer.id);
      if(!current||current.is_deleted||current.ended_at)return;
      const endedAt=new Date().toISOString();
      await upsertLocal('accounting_time',{...current,ended_at:endedAt,duration_sec:Math.max(0,Math.floor((Date.parse(endedAt)-Date.parse(current.started_at))/1000))});
    });
  }

  const labels:Record<TabKey,string>={dashboard:'Главная',notifications:'Уведомления',rewards:'Витрина наград',tasks:'Задачи',time:'Трекер времени',projects:'Проекты',microspheres:'Микросферы',day:'День и привычки',mood:'Настроение',finances:'Трекер финансов',wishlist:'Wish-лист',inventory:'Инвентарь',storage:'Места хранения',consumables:'Расходники',food_diary:'Дневник питания',food_stock:'Запасы продуктов',products:'Справочник продуктов',reading:'Чтение',correlations:'Корреляции'};
  const icons={dashboard:LayoutDashboard,notifications:Bell,rewards:Trophy,tasks:ListTodo,time:Clock,projects:Folder,microspheres:Layers,day:CalendarDays,mood:Heart,finances:Wallet,wishlist:Gift,inventory:Package,storage:Archive,consumables:Archive,food_diary:Utensils,food_stock:Refrigerator,products:BookOpen,reading:BookOpen,correlations:ChartNoAxesCombined};
  function selectModule(key:TabKey){onSelectTab(key);setDrawerOpen(false);setToolsOpen(true);}
  const navigation=<><button type="button" className="lm-brand" onClick={()=>selectModule('dashboard')} title="На главную">LIFE<span>OS</span></button><nav className="lm-nav" aria-label="Подсистемы">{APP_TABS.map((tab,i)=>{const Icon=icons[tab.key];return <React.Fragment key={tab.key}>{(i===0||APP_TABS[i-1].group!==tab.group)&&<p className="lm-nav-group">{tab.group}</p>}<button type="button" aria-current={activeTab===tab.key?'page':undefined} onClick={()=>selectModule(tab.key)}><Icon size={18} strokeWidth={1.7}/><span>{labels[tab.key]}</span>{activeTab===tab.key&&<ChevronRight className="lm-nav-arrow" size={15}/>}</button></React.Fragment>})}</nav><div className="lm-nav-footer"><span className={isOnline?'lm-online-dot':'lm-offline-dot'}/>{isOnline?'В сети':'Офлайн'}{pendingCount>0&&<span> · {pendingCount} в очереди</span>}</div></>;
  return (
    <div className="lm-shell min-h-screen bg-surface text-ink safe-top safe-bottom">
      <aside className="lm-sidebar hidden md:flex" aria-label="Основная навигация">{navigation}</aside>
      {drawerOpen&&<div className="fixed inset-0 z-40 md:hidden"><button type="button" className="absolute inset-0 bg-black/50" aria-label="Закрыть меню" onClick={()=>setDrawerOpen(false)}/><aside className="lm-sidebar lm-mobile-nav"><button type="button" className="lm-nav-close" aria-label="Закрыть меню" onClick={()=>setDrawerOpen(false)}><X size={20}/></button>{navigation}</aside></div>}
      <div className="lm-workspace">
        <header className="lm-header sticky top-0 z-30">
          <div className="lm-header-main">
            <div className="flex items-center gap-2 min-w-0"><button type="button" className="md:hidden btn-ghost" aria-label="Открыть меню" onClick={()=>setDrawerOpen(true)}><Menu size={23}/></button><select className="input lm-module-select" value={activeTab} onChange={e=>selectModule(e.target.value as TabKey)} aria-label="Выбор модуля">{APP_TABS.map(t=><option key={t.key} value={t.key}>{labels[t.key]}</option>)}</select></div>
            <div className="flex items-center gap-2"><button type="button" className="btn-ghost relative" title="Уведомления" aria-label={unread?`Уведомления, непрочитано: ${unread}`:'Уведомления'} onClick={()=>selectModule('notifications')}><Bell size={19}/>{unread>0&&<span className="absolute -top-1 -right-1 rounded-full bg-ink px-1 text-[10px] text-white">{unread>99?'99+':unread}</span>}</button>{showTools&&<button type="button" className="btn-secondary lm-tools-toggle" aria-expanded={toolsOpen} onClick={()=>setToolsOpen(v=>!v)}><SlidersHorizontal size={17}/> <span>Инструменты</span></button>}<button type="button" onClick={onManualSync} className="btn-ghost" title={syncError|| (isOnline?'Синхронизировать с Supabase':'Офлайн-режим')} aria-label="Синхронизировать">{isOnline?<Wifi size={16}/>:<WifiOff size={16}/>}<RefreshCw size={16} className={syncing?'animate-spin':''}/>{pendingCount>0&&<span>{pendingCount}</span>}{syncError&&<span className="text-red-700" aria-label="Ошибка синхронизации">!</span>}</button>{onSignOut&&<button type="button" onClick={onSignOut} className="btn-ghost" title="Выйти" aria-label="Выйти"><LogOut size={18}/></button>}</div>
          </div>
          <div className="lm-header-data">
            <div className="lm-metrics">
              <div className="lm-metric"><span>Опыт · XP</span><b><Star size={15}/>{metricVal('xp')}</b></div>
              <div className="lm-metric"><span>Сапфиры</span><b><Gem size={15}/>{metricVal('sapphires')}</b></div>
              <div className="lm-metric"><span>Баланс</span><b>{metricVal('money')}</b></div>
              <div className="lm-metric"><span>Физ. здоровье</span><b>{metricVal('physical_health')}</b></div>
              <div className="lm-metric"><span>Псих. здоровье</span><b>{metricVal('mental_health')}</b></div>
            </div>
            {activeTimer&&<div className="lm-header-timer"><span className="lm-timer-dot"/><button type="button" className="text-left min-w-0" title="Редактировать таймер" onClick={()=>openTimer(activeTimer)}><span className="block truncate text-xs">{activeTimer.description||'Без названия'}</span><b className="tabular-nums"><ElapsedTime startedAt={activeTimer.started_at} /></b></button><button type="button" onClick={stopActiveTimer} className="btn-ghost" title="Стоп" aria-label="Остановить таймер"><Square size={16}/></button></div>}
          </div>
        </header>
        <div className="lm-content-layout">
          <main className="lm-main">{children}</main>
          {showTools&&toolsOpen&&<section className="lm-tools-panel" aria-label="Инструменты модуля"><div className="lm-tools-heading"><h2>Инструменты</h2><button type="button" className="btn-ghost" aria-label="Закрыть инструменты" onClick={()=>setToolsOpen(false)}><X size={19}/></button></div>{sidebarContent}</section>}
        </div>
      </div>
      {timerDraft&&<div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"><form onSubmit={saveTimer} className="card w-full max-w-lg space-y-3 max-h-[90vh] overflow-y-auto"><h2 className="font-semibold">Редактировать активный таймер</h2><label>Описание<input required className="input" value={timerDraft.description} onChange={e=>setTimerDraft({...timerDraft,description:e.target.value})}/></label><SearchSelect options={spheres} value={timerDraft.sphere} placeholder="Сфера жизни" onChange={id=>setTimerDraft({...timerDraft,sphere:id,project:projects.find(p=>p.id===timerDraft.project)?.sphere_id===id?timerDraft.project:''})}/><SearchSelect options={projects.filter(p=>!timerDraft.sphere||p.sphere_id===timerDraft.sphere)} value={timerDraft.project} placeholder="Проект" onChange={id=>setTimerDraft({...timerDraft,project:id,sphere:projects.find(p=>p.id===id)?.sphere_id||timerDraft.sphere})}/><label>Начало<input required type="datetime-local" step="1" className="input" value={timerDraft.start} onChange={e=>setTimerDraft({...timerDraft,start:e.target.value})}/></label>{timerError&&<p role="alert" className="text-red-700">{timerError}</p>}<div className="flex justify-end gap-2"><button type="button" disabled={timerSaving} className="btn-secondary" onClick={()=>setTimerDraft(null)}>Отмена</button><button disabled={timerSaving} className="btn-primary">Сохранить</button></div></form></div>}
    </div>
  );
};
