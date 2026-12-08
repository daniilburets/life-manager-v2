// Supabase Edge Function: invoked by Supabase Cron once per minute.
// Deploy with --no-verify-jwt; ONLY the server-held NOTIFICATION_CRON_SECRET authorizes execution.
import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';
import webpush from 'npm:web-push@3.6.7';

const json=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json'}});
serve(async(req)=>{
  if(req.method!=='POST')return json({error:'Method not allowed'},405);
  const secret=Deno.env.get('NOTIFICATION_CRON_SECRET');
  if(!secret || req.headers.get('authorization')!==('Bearer '+secret))return json({error:'Forbidden'},403);
  const url=Deno.env.get('SUPABASE_URL'),key=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const publicKey=Deno.env.get('VAPID_PUBLIC_KEY'),privateKey=Deno.env.get('VAPID_PRIVATE_KEY'),subject=Deno.env.get('VAPID_SUBJECT');
  if(!url||!key||!publicKey||!privateKey||!subject)return json({error:'Missing server configuration'},500);
  webpush.setVapidDetails(subject,publicKey,privateKey);
  const supabase=createClient(url,key,{auth:{persistSession:false}});
  const {data:created,error:enqueueError}=await supabase.rpc('notification_enqueue_due',{batch_size:100});
  if(enqueueError)return json({error:'Enqueue failed',detail:enqueueError.message},500);
  const {data:claimed,error:claimError}=await supabase.rpc('notification_claim_deliveries',{batch_size:100});
  if(claimError)return json({error:'Claim failed',detail:claimError.message},500);
  let accepted=0,failed=0;
  for(const delivery of claimed??[]){
    const [{data:n,error:ne},{data:s,error:se}]=await Promise.all([
      supabase.from('notifications').select('title,body,source_type,source_id,user_id').eq('id',delivery.notification_id).single(),
      supabase.from('notification_subscriptions').select('endpoint,p256dh,auth_key,user_id,enabled').eq('id',delivery.subscription_id).single()
    ]);
    if(ne||se||!n||!s||n.user_id!==s.user_id||!s.enabled){
      await supabase.from('notification_deliveries').update({status:'failed',error:'Notification or subscription unavailable'}).eq('id',delivery.id);
      failed++;continue;
    }
    const {data:settings}=await supabase.from('notification_preferences').select('hide_push_content,quiet_from,quiet_to,timezone').eq('user_id',n.user_id).maybeSingle();
    // Quiet hours are evaluated in the user's time zone; delay rather than drop.
    if(settings?.quiet_from && settings?.quiet_to){
      try{
        const format=new Intl.DateTimeFormat('en-GB',{timeZone:settings.timezone||'UTC',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
        const parts=format.formatToParts(new Date()),hour=parts.find(p=>p.type==='hour')?.value??'00',minute=parts.find(p=>p.type==='minute')?.value??'00';
        const now=hour+':'+minute,from=settings.quiet_from.slice(0,5),to=settings.quiet_to.slice(0,5);
        const quiet=from===to?false:(from<to?now>=from&&now<to:now>=from||now<to);
        if(quiet){
          await supabase.from('notification_deliveries').update({status:'pending',next_attempt_at:new Date(Date.now()+15*60000).toISOString(),claimed_at:null}).eq('id',delivery.id);
          continue;
        }
      }catch(e){console.warn('Invalid quiet-hour timezone',e);}
    }
    const payload={title:settings?.hide_push_content?'LIFE OS':n.title,body:settings?.hide_push_content?'Новое уведомление':n.body,tag:delivery.notification_id,
      url:n.source_type==='task'?'./?tab=tasks':n.source_type==='projects'||n.source_type==='project_milestones'?'./?tab=projects':'./?tab=notifications'};
    try{
      await webpush.sendNotification({endpoint:s.endpoint,keys:{p256dh:s.p256dh,auth:s.auth_key}},JSON.stringify(payload),{TTL:3600,urgency:'normal'});
      const {error}=await supabase.from('notification_deliveries').update({status:'accepted',accepted_at:new Date().toISOString(),claimed_at:null,error:null}).eq('id',delivery.id);
      if(error)throw error;
      accepted++;
    }catch(e){
      const status=(e as {statusCode?:number}).statusCode;
      const isExpired=status===404||status===410;
      if(isExpired)await supabase.from('notification_subscriptions').update({enabled:false}).eq('id',delivery.subscription_id);
      const stop=isExpired||delivery.attempts>=5;
      const next=new Date(Date.now()+Math.min(60,2**delivery.attempts)*60000).toISOString();
      await supabase.from('notification_deliveries').update({status:stop?'failed':'pending',next_attempt_at:next,claimed_at:null,error:String(e).slice(0,500)}).eq('id',delivery.id);
      failed++;
    }
  }
  return json({ok:true,enqueued:created,claimed:claimed?.length??0,accepted,failed});
});
