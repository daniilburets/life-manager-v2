import React, { useCallback, useEffect, useState } from 'react';
import { Bell, X, Plus, Trash2, Send, Smartphone, RefreshCw } from 'lucide-react';
import { supabase } from '../lib/supabase';
import type { TabKey } from '../types/models';

type Reminder = {
  id:string; title:string; body:string; enabled:boolean; next_fire_at:string|null;
  repeat_kind:'once'|'daily'|'weekly'|'monthly'|'yearly'; timezone:string;
  local_time:string; week_days:number[]; month_day:number|null;
  priority:'low'|'normal'|'high';channel:'both'|'push'|'in_app';
  source_type:string|null;source_id:string|null;relative_minutes:number;
};
type Inbox = {id:string;title:string;body:string;created_at:string;read_at:string|null;archived_at:string|null;source_type:string|null;source_id:string|null};
type Device={id:string;device_name:string;endpoint:string;enabled:boolean;created_at:string};
type Linked={id:string;label:string;type:string};
const initial=()=>({
  id:'',title:'',body:'',enabled:true,repeat_kind:'once' as Reminder['repeat_kind'],
  next_fire_at:'',timezone:Intl.DateTimeFormat().resolvedOptions().timeZone||'Europe/Moscow',
  local_time:'09:00',week_days:[1,2,3,4,5,6,7],month_day:1,
  priority:'normal' as Reminder['priority'],channel:'both' as Reminder['channel'],
  source_type:'',source_id:'',relative_minutes:0
});
function toLocal(iso:string|null){if(!iso)return '';const d=new Date(iso);const p=(n:number)=>String(n).padStart(2,'0');return [d.getFullYear(),p(d.getMonth()+1),p(d.getDate())].join('-')+'T'+p(d.getHours())+':'+p(d.getMinutes());}
function decodeKey(value:string){const padded=value+'='.repeat((4-value.length%4)%4);const binary=atob(padded.replace(/-/g,'+').replace(/_/g,'/'));return Uint8Array.from(binary,c=>c.charCodeAt(0));}
async function check<T>(query:PromiseLike<{data:T|null;error:{message:string}|null}>):Promise<T>{
  const {data,error}=await query;if(error)throw Error(error.message);return data as T;
}

export const NotificationCenter:React.FC<{onSelectTab:(tab:TabKey)=>void}> = ({onSelectTab})=>{
  const [open,setOpen]=useState(false),[screen,setScreen]=useState<'inbox'|'reminders'|'devices'|'settings'>('inbox');
  const [filter,setFilter]=useState<'all'|'unread'|'archive'>('all');
  const [inbox,setInbox]=useState<Inbox[]>([]),[reminders,setReminders]=useState<Reminder[]>([]),[devices,setDevices]=useState<Device[]>([]);
  const [links,setLinks]=useState<Linked[]>([]);
  const [draft,setDraft]=useState(initial),[editing,setEditing]=useState(false);
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState('');
  const [quietFrom,setQuietFrom]=useState(''),[quietTo,setQuietTo]=useState(''),[hideContent,setHideContent]=useState(false);
  const [deviceName,setDeviceName]=useState('');
  const pushKey=((import.meta as unknown as {env:Record<string,string|undefined>}).env.VITE_VAPID_PUBLIC_KEY)||'';
  const unread=inbox.filter(n=>!n.read_at&&!n.archived_at).length;
  const refresh=useCallback(async()=>{
    if(!supabase)return;
    try {
      const [n,r,d,p]=await Promise.all([
        check<Inbox[]>(supabase.from('notifications').select('id,title,body,created_at,read_at,archived_at,source_type,source_id').order('created_at',{ascending:false}).limit(200)),
        check<Reminder[]>(supabase.from('notification_reminders').select('*').order('created_at',{ascending:false})),
        check<Device[]>(supabase.from('notification_subscriptions').select('id,device_name,endpoint,enabled,created_at').order('created_at',{ascending:false})),
        check<{quiet_from:string|null;quiet_to:string|null;hide_push_content:boolean}|null>(supabase.from('notification_preferences').select('quiet_from,quiet_to,hide_push_content').maybeSingle())
      ]);
      setInbox(n||[]);setReminders(r||[]);setDevices(d||[]);setQuietFrom(p?.quiet_from?.slice(0,5)||'');setQuietTo(p?.quiet_to?.slice(0,5)||'');setHideContent(Boolean(p?.hide_push_content));
      setError('');
    }catch(e){setError(String(e));}
  },[]);
  useEffect(()=>{void refresh();const t=window.setInterval(()=>{if(document.visibilityState==='visible')void refresh();},30000);return()=>window.clearInterval(t);},[refresh]);
  useEffect(()=>{if(!open||!supabase)return;void (async()=>{
    const [tasks,projects,milestones,habits,streaks]=await Promise.all([
      supabase.from('task').select('id,title').eq('is_deleted',false).limit(300),
      supabase.from('projects').select('id,name').eq('is_deleted',false).limit(300),
      supabase.from('project_milestones').select('id,title').eq('is_deleted',false).limit(300),
      supabase.from('daily_habits').select('id,name').eq('is_deleted',false).limit(300),
      supabase.from('abstinence_streaks').select('id,title').eq('is_deleted',false).limit(300)
    ]);
    setLinks([...(tasks.data||[]).map(v=>({id:v.id,label:v.title,type:'task'})),
      ...(projects.data||[]).map(v=>({id:v.id,label:v.name,type:'projects'})),
      ...(milestones.data||[]).map(v=>({id:v.id,label:v.title,type:'project_milestones'})),
      ...(habits.data||[]).map(v=>({id:v.id,label:v.name,type:'daily_habits'})),
      ...(streaks.data||[]).map(v=>({id:v.id,label:v.title,type:'abstinence_streaks'}))]);
  })().catch(e=>setError(String(e)));},[open]);
  const action=async(fn:()=>Promise<unknown>)=>{setBusy(true);setError('');setMessage('');try{await fn();await refresh();}catch(e){setError(e instanceof Error?e.message:String(e));}finally{setBusy(false);}};
  const modifyInbox=(id:string,patch:Record<string,string|null>)=>action(async()=>{if(!supabase)return;await check(supabase.from('notifications').update(patch).eq('id',id).select('id').single());});
  const navigate=(n:Inbox)=>{if(!n.read_at)void modifyInbox(n.id,{read_at:new Date().toISOString()});const tab=n.source_type==='task'?'tasks':n.source_type==='projects'||n.source_type==='project_milestones'?'projects':n.source_type==='daily_habits'||n.source_type==='abstinence_streaks'?'day':null;if(tab){onSelectTab(tab);setOpen(false);}};
  const saveReminder=()=>action(async()=>{
    if(!supabase)return;
    if(!draft.title.trim())throw Error('Укажите название');
    if(!draft.source_id&&!draft.next_fire_at)throw Error('Укажите дату и время');
    if(draft.source_id && draft.repeat_kind!=='once')throw Error('Повторение связанных дат пока не поддерживается');
    const next=draft.source_id?null:new Date(draft.next_fire_at).toISOString();
    if(next&&Date.parse(next)<=Date.now())throw Error('Дата должна быть в будущем');
    const date=draft.source_id?null:new Date(draft.next_fire_at);
    const localTime=draft.source_id?draft.local_time:[String(date!.getHours()).padStart(2,'0'),String(date!.getMinutes()).padStart(2,'0')].join(':');
    const payload={
      title:draft.title.trim(),body:draft.body,enabled:draft.enabled,
      repeat_kind:draft.repeat_kind,timezone:draft.timezone,local_time:localTime,
      week_days:draft.week_days,month_day:draft.repeat_kind==='monthly'?draft.month_day:null,
      priority:draft.priority,channel:draft.channel,
      source_type:draft.source_type||null,source_id:draft.source_id||null,
      relative_minutes:draft.source_id?Number(draft.relative_minutes):0,next_fire_at:next,
    };
    if(draft.id){await check(supabase.from('notification_reminders').update(payload).eq('id',draft.id).select('id').single());}
    else{await check(supabase.from('notification_reminders').insert(payload).select('id').single());}
    setEditing(false);setDraft(initial());
  });
  const removeReminder=(r:Reminder)=>{if(!confirm('Удалить напоминание?'))return;void action(async()=>{if(!supabase)return;await check(supabase.from('notification_reminders').delete().eq('id',r.id).select('id').single());});};
  const startEdit=(r?:Reminder)=>{
    setDraft(r?{id:r.id,title:r.title,body:r.body,enabled:r.enabled,repeat_kind:r.repeat_kind,
      next_fire_at:toLocal(r.next_fire_at),timezone:r.timezone,local_time:r.local_time.slice(0,5),
      week_days:r.week_days,month_day:r.month_day||1,priority:r.priority,channel:r.channel,
      source_type:r.source_type||'',source_id:r.source_id||'',relative_minutes:r.relative_minutes}:initial());
    setEditing(true);setScreen('reminders');setOpen(true);
  };
  const subscribe=()=>action(async()=>{
    if(!supabase)throw Error('Нужен вход через Supabase');
    if(!('serviceWorker' in navigator)||!('PushManager' in window))throw Error('Web Push не поддерживается браузером');
    if(!window.isSecureContext)throw Error('Требуется HTTPS');
    if(!pushKey)throw Error('Не задан VITE_VAPID_PUBLIC_KEY в настройках сборки');
    if(Notification.permission==='denied')throw Error('Уведомления запрещены в настройках устройства');
    const permission=await Notification.requestPermission();
    if(permission!=='granted')throw Error('Разрешение не предоставлено');
    const sw=await navigator.serviceWorker.ready;
    let sub=await sw.pushManager.getSubscription();
    if(!sub)sub=await sw.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:decodeKey(pushKey) as BufferSource});
    const json=sub.toJSON();
    const endpoint=sub.endpoint,keys=json.keys;
    if(!keys?.p256dh||!keys.auth)throw Error('Нет ключей подписки');
    await check(supabase.from('notification_subscriptions').upsert({endpoint,p256dh:keys.p256dh,auth_key:keys.auth,
      device_name:deviceName.trim()||navigator.platform||'Устройство',enabled:true},{onConflict:'endpoint'}).select('id').single());
    setMessage('Устройство зарегистрировано');
  });
  const updateDevice=(device:Device,enabled:boolean)=>action(async()=>{
    if(!supabase)return;await check(supabase.from('notification_subscriptions').update({enabled}).eq('id',device.id).select('id').single());
  });
  const testDevice=(device:Device)=>action(async()=>{if(!supabase)return;await check(supabase.rpc('notification_send_test',{device_id:device.id}));setMessage('Тест поставлен в очередь. Отправка выполняется ближайшим запуском Cron.');});
  const savePreferences=()=>action(async()=>{
    if(!supabase)return;if(Boolean(quietFrom)!==Boolean(quietTo))throw Error('Укажите начало и конец тихих часов');
    const {data:{user}}=await supabase.auth.getUser();if(!user)throw Error('Нет авторизации');
    await check(supabase.from('notification_preferences').upsert({user_id:user.id,
      quiet_from:quietFrom||null,quiet_to:quietTo||null,hide_push_content:hideContent,
      timezone:Intl.DateTimeFormat().resolvedOptions().timeZone||'Europe/Moscow'}).select('user_id').single());
    setMessage('Настройки сохранены');
  });
  return <div className="relative">
    <button type="button" className="btn-ghost relative" title="Уведомления" aria-label={'Уведомления'+(unread?', непрочитано: '+unread:'')} onClick={()=>{setOpen(v=>!v);void refresh();}}><Bell size={19}/>{unread>0&&<span className="absolute -top-1 -right-1 bg-ink text-white rounded-full text-[10px] px-1">{unread>99?'99+':unread}</span>}</button>
    {open&&<div className="lm-notifications-panel" role="dialog" aria-label="Центр уведомлений">
      <div className="flex justify-between items-center gap-2"><h2 className="font-semibold">Уведомления</h2><button type="button" className="btn-ghost" aria-label="Закрыть" onClick={()=>setOpen(false)}><X size={18}/></button></div>
      <div className="flex flex-wrap gap-1 my-3">{([['inbox','Входящие'],['reminders','Напоминания'],['devices','Устройства'],['settings','Настройки']] as const).map(([key,label])=><button type="button" key={key} className={screen===key?'btn-primary':'btn-secondary'} onClick={()=>{setScreen(key);setEditing(false);}}>{label}</button>)}</div>
      {error&&<p role="alert" className="text-red-700 text-xs mb-2">{error}</p>}
      {message&&<p role="status" className="text-xs mb-2">{message}</p>}
      {!supabase&&<p>Для уведомлений требуется вход через Supabase.</p>}
      {supabase&&screen==='inbox'&&<div>
        <div className="flex gap-1 mb-2">{(['all','unread','archive'] as const).map(k=><button type="button" key={k} className={filter===k?'btn-primary':'btn-secondary'} onClick={()=>setFilter(k)}>{k==='all'?'Все':k==='unread'?'Непрочитанные':'Архив'}</button>)}<button type="button" className="btn-ghost ml-auto" title="Обновить" onClick={()=>void refresh()}><RefreshCw size={16}/></button></div>
        {inbox.filter(n=>filter==='archive'?Boolean(n.archived_at):!n.archived_at&&(filter!=='unread'||!n.read_at)).map(n=><div key={n.id} className="lm-notification-item">
          <button type="button" className="flex-1 text-left min-w-0" onClick={()=>navigate(n)}><strong>{!n.read_at?'● ':''}{n.title}</strong><p className="text-xs whitespace-pre-wrap break-words">{n.body}</p><small className="text-ink-muted">{new Date(n.created_at).toLocaleString('ru-RU')}</small></button>
          <div className="flex flex-col gap-1">{!n.read_at&&<button type="button" className="btn-ghost" title="Прочитано" onClick={()=>void modifyInbox(n.id,{read_at:new Date().toISOString()})}>✓</button>}<button type="button" className="btn-ghost" title={n.archived_at?'Из архива':'В архив'} onClick={()=>void modifyInbox(n.id,{archived_at:n.archived_at?null:new Date().toISOString()})}>▣</button></div>
        </div>)}{inbox.length===0&&<p className="text-sm text-ink-muted">Уведомлений пока нет.</p>}
      </div>}
      {supabase&&screen==='reminders'&&<div className="space-y-3">
        {!editing?<><button type="button" className="btn-primary" onClick={()=>startEdit()}><Plus size={15}/> Напоминание</button>
          {reminders.map(r=><div className="lm-notification-item" key={r.id}><button type="button" className="text-left flex-1 min-w-0" onClick={()=>startEdit(r)}><strong>{r.title}</strong><p className="text-xs">{r.next_fire_at?new Date(r.next_fire_at).toLocaleString('ru-RU'):'Без даты'} · {r.repeat_kind==='once'?'Разовое':r.repeat_kind}</p></button><input aria-label="Включено" title="Включить/отключить" type="checkbox" checked={r.enabled} onChange={e=>void action(async()=>{if(!supabase)return;await check(supabase.from('notification_reminders').update({enabled:e.target.checked}).eq('id',r.id).select('id').single());})}/><button className="btn-ghost" type="button" title="Удалить" onClick={()=>removeReminder(r)}><Trash2 size={16}/></button></div>)}
        </>:<form className="space-y-3" onSubmit={e=>{e.preventDefault();void saveReminder();}}>
          <h3>{draft.id?'Редактировать':'Новое напоминание'}</h3>
          <label className="block text-xs">Название<input className="input mt-1" required maxLength={200} value={draft.title} onChange={e=>setDraft({...draft,title:e.target.value})}/></label>
          <label className="block text-xs">Описание<textarea className="input mt-1" rows={2} value={draft.body} onChange={e=>setDraft({...draft,body:e.target.value})}/></label>
          <label className="block text-xs">Связать с объектом<select className="input mt-1" value={draft.source_type&&draft.source_id?draft.source_type+':'+draft.source_id:''} onChange={e=>{const [type,id]=e.target.value.split(':');setDraft({...draft,source_type:type||'',source_id:id||'',repeat_kind:'once'});}}><option value="">Независимое напоминание</option>{links.map(l=><option key={l.type+':'+l.id} value={l.type+':'+l.id}>{l.type}: {l.label}</option>)}</select></label>
          {draft.source_id?<label className="block text-xs">Смещение относительно даты объекта, минут<input type="number" className="input mt-1" min="-525600" max="525600" value={draft.relative_minutes} onChange={e=>setDraft({...draft,relative_minutes:Number(e.target.value)})}/><small>Отрицательное число — раньше даты. Для объекта без даты доставка не планируется.</small></label>:
          <><label className="block text-xs">Первое срабатывание<input className="input mt-1" required type="datetime-local" value={draft.next_fire_at} onChange={e=>setDraft({...draft,next_fire_at:e.target.value})}/></label>
          <label className="block text-xs">Повторение<select className="input mt-1" value={draft.repeat_kind} onChange={e=>setDraft({...draft,repeat_kind:e.target.value as Reminder['repeat_kind']})}><option value="once">Разовое</option><option value="daily">Каждый день</option><option value="weekly">По дням недели</option><option value="monthly">Ежемесячно</option><option value="yearly">Ежегодно</option></select></label>
          {draft.repeat_kind==='weekly'&&<div className="flex flex-wrap gap-2">{['Пн','Вт','Ср','Чт','Пт','Сб','Вс'].map((label,i)=><label key={i} className="text-xs"><input type="checkbox" checked={draft.week_days.includes(i+1)} onChange={e=>setDraft({...draft,week_days:e.target.checked?[...draft.week_days,i+1]:draft.week_days.filter(d=>d!==i+1)})}/>{label}</label>)}</div>}
          {draft.repeat_kind==='monthly'&&<label className="block text-xs">Число месяца<input className="input mt-1" type="number" min="1" max="31" value={draft.month_day} onChange={e=>setDraft({...draft,month_day:Number(e.target.value)})}/></label>}</>}
          <label className="block text-xs">Часовой пояс<input className="input mt-1" value={draft.timezone} onChange={e=>setDraft({...draft,timezone:e.target.value})}/></label>
          <div className="grid grid-cols-2 gap-2"><label className="text-xs">Приоритет<select className="input mt-1" value={draft.priority} onChange={e=>setDraft({...draft,priority:e.target.value as Reminder['priority']})}><option value="low">Низкий</option><option value="normal">Обычный</option><option value="high">Высокий</option></select></label><label className="text-xs">Канал<select className="input mt-1" value={draft.channel} onChange={e=>setDraft({...draft,channel:e.target.value as Reminder['channel']})}><option value="both">Push + центр</option><option value="push">Push + запись в журнал</option><option value="in_app">Только центр</option></select></label></div>
          <div className="flex gap-2"><button type="button" className="btn-secondary" onClick={()=>setEditing(false)}>Отмена</button><button className="btn-primary" disabled={busy}>Сохранить</button></div>
        </form>}
      </div>}
      {supabase&&screen==='devices'&&<div className="space-y-3"><p className="text-xs text-ink-muted">На iPhone: iOS 16.4+, Safari → «На экран Домой» → открыть установленное приложение. Разрешение запрашивается только по нажатию.</p>
        <label className="block text-xs">Название устройства<input className="input mt-1" placeholder="iPhone / ПК" value={deviceName} onChange={e=>setDeviceName(e.target.value)}/></label>
        <button type="button" className="btn-primary" disabled={busy} onClick={()=>void subscribe()}><Smartphone size={16}/> Подключить это устройство</button>
        {!pushKey&&<p className="text-xs text-red-700">VAPID public key отсутствует в сборке.</p>}
        {devices.map(d=><div className="lm-notification-item" key={d.id}><div className="flex-1 min-w-0"><strong>{d.device_name}</strong><p className="text-xs">{d.enabled?'Включено':'Отключено'}</p></div><button type="button" className="btn-secondary" disabled={busy||!d.enabled} onClick={()=>void testDevice(d)}><Send size={14}/> Тест</button><button type="button" className="btn-ghost" onClick={()=>void updateDevice(d,!d.enabled)}>{d.enabled?'Откл.':'Вкл.'}</button></div>)}
      </div>}
      {supabase&&screen==='settings'&&<div className="space-y-3"><p className="text-xs">Тихие часы откладывают push до окончания интервала (проверка каждые 15 минут). Внутренние уведомления остаются в журнале.</p><div className="grid grid-cols-2 gap-2"><label className="text-xs">С<input type="time" className="input mt-1" value={quietFrom} onChange={e=>setQuietFrom(e.target.value)}/></label><label className="text-xs">До<input type="time" className="input mt-1" value={quietTo} onChange={e=>setQuietTo(e.target.value)}/></label></div><label className="flex gap-2 text-xs"><input type="checkbox" checked={hideContent} onChange={e=>setHideContent(e.target.checked)}/> Скрывать текст push на экране блокировки</label><button type="button" className="btn-primary" disabled={busy} onClick={()=>void savePreferences()}>Сохранить</button></div>}
    </div>}
  </div>;
};
