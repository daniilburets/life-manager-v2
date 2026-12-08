-- LIFE OS: scheduled reminders, inbox, web-push subscriptions and delivery journal.
-- Apply after 008_food_stock_precision.sql. Never expose VAPID private keys in SQL/client.
create extension if not exists pgcrypto;

create table if not exists public.notification_reminders (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 title text not null check (length(trim(title)) between 1 and 200),
 body text not null default '',
 enabled boolean not null default true,
 priority text not null default 'normal' check (priority in ('low','normal','high')),
 channel text not null default 'both' check (channel in ('in_app','push','both')),
 repeat_kind text not null default 'once' check (repeat_kind in ('once','daily','weekly','monthly','yearly')),
 timezone text not null default 'Europe/Moscow',
 local_time time not null default '09:00',
 week_days integer[] not null default '{1,2,3,4,5,6,7}',
 month_day integer check (month_day between 1 and 31),
 next_fire_at timestamptz,
 source_type text check (source_type is null or source_type in ('task','projects','project_milestones','daily_habits','abstinence_streaks')),
 source_id uuid,
 relative_minutes integer not null default 0 check (relative_minutes between -525600 and 525600),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 check ((source_type is null and source_id is null) or (source_type is not null and source_id is not null)),
 check (repeat_kind = 'once' or source_type is null)
);
create index if not exists notification_reminders_due_idx on public.notification_reminders(next_fire_at) where enabled;
create index if not exists notification_reminders_source_idx on public.notification_reminders(source_type,source_id) where source_id is not null;

create table if not exists public.notification_preferences (
 user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
 timezone text not null default 'Europe/Moscow',
 quiet_from time,
 quiet_to time,
 hide_push_content boolean not null default false,
 updated_at timestamptz not null default now(),
 check ((quiet_from is null) = (quiet_to is null))
);
create table if not exists public.notification_subscriptions (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 endpoint text not null unique,
 p256dh text not null,
 auth_key text not null,
 device_name text not null default 'Устройство',
 enabled boolean not null default true,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create index if not exists notification_subscriptions_user_idx on public.notification_subscriptions(user_id);

create table if not exists public.notifications (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 reminder_id uuid references public.notification_reminders(id) on delete set null,
 occurrence_at timestamptz not null,
 title text not null,
 body text not null default '',
 priority text not null default 'normal',
 source_type text,
 source_id uuid,
 read_at timestamptz,
 archived_at timestamptz,
 created_at timestamptz not null default now(),
 unique(reminder_id,occurrence_at)
);
create index if not exists notifications_user_idx on public.notifications(user_id,created_at desc);
create table if not exists public.notification_deliveries (
 id uuid primary key default gen_random_uuid(),
 notification_id uuid not null references public.notifications(id) on delete cascade,
 subscription_id uuid not null references public.notification_subscriptions(id) on delete cascade,
 status text not null default 'pending' check (status in ('pending','processing','accepted','failed')),
 attempts integer not null default 0,
 next_attempt_at timestamptz not null default now(),
 claimed_at timestamptz,
 accepted_at timestamptz,
 error text,
 created_at timestamptz not null default now(),
 unique(notification_id,subscription_id)
);
create index if not exists notification_deliveries_pending_idx on public.notification_deliveries(next_attempt_at) where status in ('pending','processing');

alter table public.notification_reminders enable row level security;
alter table public.notification_preferences enable row level security;
alter table public.notification_subscriptions enable row level security;
alter table public.notifications enable row level security;
alter table public.notification_deliveries enable row level security;
drop policy if exists owner_all on public.notification_reminders;
create policy owner_all on public.notification_reminders for all to authenticated using (auth.uid()=user_id) with check (auth.uid()=user_id);
drop policy if exists owner_all on public.notification_preferences;
create policy owner_all on public.notification_preferences for all to authenticated using (auth.uid()=user_id) with check (auth.uid()=user_id);
drop policy if exists owner_all on public.notification_subscriptions;
create policy owner_all on public.notification_subscriptions for all to authenticated using (auth.uid()=user_id) with check (auth.uid()=user_id);
drop policy if exists owner_read on public.notifications;
create policy owner_read on public.notifications for select to authenticated using (auth.uid()=user_id);
drop policy if exists owner_update on public.notifications;
create policy owner_update on public.notifications for update to authenticated using (auth.uid()=user_id) with check (auth.uid()=user_id);
-- Delivery journals cannot be tampered with from browser. Read-only journal view via RLS.
drop policy if exists owner_read on public.notification_deliveries;
create policy owner_read on public.notification_deliveries for select to authenticated
 using (exists(select 1 from public.notifications n where n.id=notification_id and n.user_id=auth.uid()));

-- Validate time zone and prevent linking a user's reminder to another user's item.
create or replace function public.notification_validate_reminder()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare src jsonb; src_date text; src_user uuid; s_table text;
begin
 if not exists(select 1 from pg_timezone_names where name=new.timezone) then raise exception 'Invalid time zone'; end if;
 if new.repeat_kind='weekly' and (cardinality(new.week_days)=0 or exists(select 1 from unnest(new.week_days) d where d not between 1 and 7)) then raise exception 'Invalid week days'; end if;
 if new.source_id is not null then
  s_table := new.source_type;
  execute format('select to_jsonb(t), t.user_id from public.%I t where id=$1',s_table) into src,src_user using new.source_id;
  if src is null or src_user<>new.user_id then raise exception 'Invalid linked object'; end if;
  if coalesce((src->>'is_deleted')::boolean,false) then new.enabled:=false; end if;
  if new.source_type='task' and src->>'status' in ('ВЫПОЛНЕНО','НЕ АКТУАЛЬНО','НЕ ВЫПОЛНЕНО') then new.enabled:=false; end if;
  if new.source_type='projects' and src->>'status' in ('completed','cancelled','archived') then new.enabled:=false; end if;
  if new.source_type='project_milestones' and coalesce((src->>'is_completed')::boolean,false) then new.enabled:=false; end if;
  if new.source_type='daily_habits' and not coalesce((src->>'is_active')::boolean,false) then new.enabled:=false; end if;
  src_date:=coalesce(src->>'deadline_date',src->>'planned_date',src->>'target_date');
  if src_date is not null and src_date<>'' then
   new.next_fire_at:=((src_date::date + new.local_time) at time zone new.timezone) + make_interval(mins=>new.relative_minutes);
  else
   new.next_fire_at:=null;
  end if;
 end if;
 new.updated_at:=now();
 return new;
end $$;
drop trigger if exists notification_validate on public.notification_reminders;
create trigger notification_validate before insert or update on public.notification_reminders
 for each row execute function public.notification_validate_reminder();

-- Recompute linked relative notifications when source date/status changes (including offline sync writes).
create or replace function public.notification_refresh_linked()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
 update public.notification_reminders set updated_at=now()
 where source_type=TG_TABLE_NAME and source_id=NEW.id;
 return NEW;
end $$;
do $$declare tbl text; begin
 foreach tbl in array array['task','projects','project_milestones','daily_habits','abstinence_streaks'] loop
  execute format('drop trigger if exists notification_source_refresh on public.%I',tbl);
  execute format('create trigger notification_source_refresh after update of updated_at on public.%I for each row execute function public.notification_refresh_linked()',tbl);
 end loop;
end $$;

-- Return next civil-time occurrence, preserving wall-clock time during DST transitions.
create or replace function public.notification_next_occurrence(r public.notification_reminders, after_at timestamptz)
returns timestamptz language plpgsql stable set search_path=public,pg_temp as $$
declare d date; candidate timestamptz; anchor date; i integer;
begin
 if r.repeat_kind='once' then return null; end if;
 anchor:=(r.next_fire_at at time zone r.timezone)::date;
 for i in 0..735 loop
  d := (after_at at time zone r.timezone)::date + i;
  if (r.repeat_kind='daily'
   or (r.repeat_kind='weekly' and extract(isodow from d)::integer=any(r.week_days))
   or (r.repeat_kind='monthly' and extract(day from d)::integer=coalesce(r.month_day,extract(day from anchor)::integer))
   or (r.repeat_kind='yearly' and extract(month from d)=extract(month from anchor) and extract(day from d)=extract(day from anchor))) then
    candidate := (d + r.local_time) at time zone r.timezone;
    if candidate>after_at then return candidate; end if;
  end if;
 end loop;
 return null;
end $$;

-- Set-based claim: exactly one inbox item per occurrence across concurrent cron workers.
create or replace function public.notification_enqueue_due(batch_size integer default 100)
returns integer language plpgsql security definer set search_path=public,pg_temp as $$
declare r public.notification_reminders; notification_id uuid; fire_at timestamptz; count_enqueued integer:=0;
begin
 if auth.role() is distinct from 'service_role' then raise exception 'Forbidden'; end if;
 for r in select * from public.notification_reminders
   where enabled and next_fire_at is not null and next_fire_at<=now()
   order by next_fire_at for update skip locked limit least(greatest(batch_size,1),200)
 loop
  fire_at:=r.next_fire_at;
  insert into public.notifications(user_id,reminder_id,occurrence_at,title,body,priority,source_type,source_id)
  values(r.user_id,r.id,fire_at,r.title,r.body,r.priority,r.source_type,r.source_id)
  on conflict(reminder_id,occurrence_at) do nothing returning id into notification_id;
  if notification_id is not null then
    if r.channel in ('both','push') then
     insert into public.notification_deliveries(notification_id,subscription_id)
     select notification_id,s.id from public.notification_subscriptions s
     where s.user_id=r.user_id and s.enabled on conflict do nothing;
    end if;
    count_enqueued:=count_enqueued+1;
  end if;
  update public.notification_reminders set
   enabled=case when r.repeat_kind='once' then false else enabled end,
   next_fire_at=public.notification_next_occurrence(r,greatest(now(),fire_at)),
   updated_at=now() where id=r.id;
  notification_id:=null;
 end loop;
 return count_enqueued;
end $$;
revoke all on function public.notification_enqueue_due(integer) from public,anon,authenticated;

create or replace function public.notification_claim_deliveries(batch_size integer default 100)
returns setof public.notification_deliveries language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if auth.role() is distinct from 'service_role' then raise exception 'Forbidden'; end if;
 return query
 with picked as (
  select id from public.notification_deliveries
  where (status='pending' and next_attempt_at<=now())
     or (status='processing' and claimed_at<now()-interval '5 minutes')
  order by next_attempt_at for update skip locked limit least(greatest(batch_size,1),200)
 )
 update public.notification_deliveries d
  set status='processing',claimed_at=now(),attempts=d.attempts+1
 from picked where d.id=picked.id returning d.*;
end $$;
revoke all on function public.notification_claim_deliveries(integer) from public,anon,authenticated;
