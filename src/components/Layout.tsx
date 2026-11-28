import React, { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Menu, X, RefreshCw, Square, Wifi, WifiOff, LogOut, Monitor, Sparkles } from 'lucide-react';
import { db, upsertLocal } from '../lib/db';
import { SearchSelect } from './SearchSelect';
import { APP_TABS, TabKey, AccountingTime } from '../types/models';

interface LayoutProps {
  activeTab: TabKey;
  onSelectTab: (tab: TabKey) => void;
  sidebarContent: React.ReactNode;
  children: React.ReactNode;
  syncing: boolean;
  onManualSync: () => void;
  onSignOut?: () => void;
}

function formatDuration(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return [h, m, s].map((v) => String(v).padStart(2, '0')).join(':');
}

export const Layout: React.FC<LayoutProps> = ({
  activeTab,
  onSelectTab,
  sidebarContent,
  children,
  syncing,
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
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [tick, setTick] = useState(Date.now());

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

  useEffect(() => {
    if (!activeTimer) return;
    const id = setInterval(() => setTick(Date.now()), 1000);
    return () => clearInterval(id);
  }, [activeTimer]);

  const totalRub = accounts.filter(a=>a.name.trim().toLocaleLowerCase('ru-RU')!=='кредитка (сбер)').reduce((acc, a) => acc + Number(a.balance) * Number(a.fx_rate_to_rub || 1), 0);
  const metricVal = (code: string) => {
    if (code === 'money') return Math.round(totalRub).toLocaleString('ru-RU') + ' ₽';
    const m = metrics.find((x) => x.code === code);
    if (code === 'xp' || code === 'sapphires') return Number(m?.current_value ?? 0).toLocaleString('ru-RU',{minimumFractionDigits:2,maximumFractionDigits:2});
    if (!m) return '0';
    return m.max_value ? `${Math.round(m.current_value)}/${m.max_value}` : String(Math.round(m.current_value));
  };

  async function stopActiveTimer() {
    if (!activeTimer) return;
    const endedAt = new Date().toISOString();
    const durationSec = Math.max(1, Math.floor((Date.parse(endedAt) - Date.parse(activeTimer.started_at)) / 1000));
    await upsertLocal('accounting_time', {
      ...activeTimer,
      ended_at: endedAt,
      duration_sec: durationSec,
    });
  }

  const elapsedSec = activeTimer
    ? Math.max(0, Math.floor((tick - Date.parse(activeTimer.started_at)) / 1000))
    : 0;

  const moduleControls=<div className="lm-module-controls"><p className="lm-kicker mb-3">Инструменты модуля</p>{sidebarContent}</div>;
  return (
    <div className="lm-shell min-h-screen flex flex-col bg-surface text-ink safe-top safe-bottom">
      {/* Верхняя панель (Header § 3.1) */}
      <header className="lm-header sticky top-0 z-30 border-b px-3 sm:px-5 py-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            className="md:hidden btn-ghost p-1.5 border border-border"
            onClick={() => setDrawerOpen(true)}
            aria-label="Открыть меню"
          >
            <Menu className="w-4 h-4" />
          </button>
          <button type="button" onClick={()=>onSelectTab('dashboard')} className="lm-brand" title="На главную"><span className="lm-brand-mark"><Monitor size={21}/></span>Life Manager <Sparkles size={14}/></button>
          <select className="input lm-module-select py-2 text-sm font-medium" value={activeTab} onChange={e=>{onSelectTab(e.target.value as TabKey);setDrawerOpen(false);}} aria-label="Выбор модуля">{APP_TABS.map(t=><option key={t.key} value={t.key}>{t.group}: {t.key==='time'?'Трекер времени':t.key==='finances'?'Трекер финансов':t.label}</option>)}</select>
        </div>

        {/* Компактный виджет активного таймера */}
        {activeTimer && (
          <div className="flex items-center gap-2 border border-ink bg-surface-muted px-2.5 py-1 text-xs">
            <span className="inline-block w-2 h-2 bg-ink animate-pulse" />
            <button type="button" className="flex items-center gap-2 text-left" title="Редактировать таймер" onClick={()=>openTimer(activeTimer)}><span className="max-w-[140px] truncate font-medium">{activeTimer.description||'Без названия'}</span><span className="font-mono font-semibold">{formatDuration(elapsedSec)}</span></button>
            <button type="button" onClick={stopActiveTimer} className="btn-primary px-1.5 py-0.5 text-xs" title="Стоп">
              <Square className="w-3 h-3" />
            </button>
          </div>
        )}

        {/* 5 активных метрик MVP (§ 2.2) + Статус синхронизации */}
        <div className="flex items-center gap-2 flex-wrap">
          <div className="lm-metrics flex flex-wrap items-center gap-2 text-xs font-mono border px-3 py-2">
            <span title="Опыт">XP: <b>{metricVal('xp')}</b></span>
            <span className="text-border">|</span>
            <span title="Сапфиры">💎 <b>{metricVal('sapphires')}</b></span>
            <span className="text-border">|</span>
            <span title="Деньги (все счета в RUB)">₽ <b>{metricVal('money')}</b></span>
            <span className="text-border hidden lg:inline">|</span>
            <span className="hidden lg:inline" title="Физическое здоровье">Физ: <b>{metricVal('physical_health')}</b></span>
            <span className="text-border hidden lg:inline">|</span>
            <span className="hidden lg:inline" title="Психическое здоровье">Псих: <b>{metricVal('mental_health')}</b></span>
          </div>

          <button
            type="button"
            onClick={onManualSync}
            className="btn-secondary px-2 py-1 text-xs"
            title={isOnline ? 'Синхронизировать с Supabase' : 'Офлайн-режим'}
          >
            {isOnline ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
            <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
            {pendingCount > 0 && <span className="font-mono">({pendingCount})</span>}
          </button>

          {onSignOut && (
            <button type="button" onClick={onSignOut} className="btn-ghost p-1.5" title="Выйти">
              <LogOut className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </header>

      <div className="flex-1 flex min-h-0">
        {/* Десктопная боковая панель */}
        <aside className="lm-sidebar hidden md:flex md:w-60 lg:w-64 shrink-0 flex-col p-3 m-3 mr-0 self-start sticky top-24 max-h-[calc(100vh-7rem)] overflow-y-auto gap-3">
          {moduleControls}
        </aside>

        {/* Мобильный Drawer (< 768px) */}
        {drawerOpen && (
          <div className="fixed inset-0 z-40 flex md:hidden">
            <div className="fixed inset-0 bg-black/40" onClick={() => setDrawerOpen(false)} />
            <aside className="relative z-50 w-72 max-w-[85vw] bg-white border-r border-ink p-3 overflow-y-auto flex flex-col gap-3">
              <div className="flex items-center justify-between border-b border-border pb-2">
                <span className="text-xs font-semibold uppercase tracking-wider">Панель модуля</span>
                <button type="button" onClick={() => setDrawerOpen(false)} className="btn-ghost p-1">
                  <X className="w-4 h-4" />
                </button>
              </div>
                  {moduleControls}
            </aside>
          </div>
        )}

        {/* Основная рабочая область */}
        <main className="flex-1 min-w-0 overflow-y-auto p-3 sm:p-5">{children}</main>
      </div>
      {timerDraft&&<div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"><form onSubmit={saveTimer} className="card w-full max-w-lg space-y-3 max-h-[90vh] overflow-y-auto"><h2 className="font-semibold">Редактировать активный таймер</h2><label>Описание<input required className="input" value={timerDraft.description} onChange={e=>setTimerDraft({...timerDraft,description:e.target.value})}/></label><SearchSelect options={spheres} value={timerDraft.sphere} placeholder="Сфера жизни" onChange={id=>setTimerDraft({...timerDraft,sphere:id,project:projects.find(p=>p.id===timerDraft.project)?.sphere_id===id?timerDraft.project:''})}/><SearchSelect options={projects.filter(p=>!timerDraft.sphere||p.sphere_id===timerDraft.sphere)} value={timerDraft.project} placeholder="Проект" onChange={id=>setTimerDraft({...timerDraft,project:id,sphere:projects.find(p=>p.id===id)?.sphere_id||timerDraft.sphere})}/><label>Начало<input required type="datetime-local" step="1" className="input" value={timerDraft.start} onChange={e=>setTimerDraft({...timerDraft,start:e.target.value})}/></label>{timerError&&<p role="alert" className="text-red-700">{timerError}</p>}<div className="flex justify-end gap-2"><button type="button" disabled={timerSaving} className="btn-secondary" onClick={()=>setTimerDraft(null)}>Отмена</button><button disabled={timerSaving} className="btn-primary">Сохранить</button></div></form></div>}
    </div>
  );
};
