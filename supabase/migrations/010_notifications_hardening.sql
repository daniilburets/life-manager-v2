-- Harden inbox writes: browser may only change read/archive state.
revoke update on public.notifications from authenticated;
grant update (read_at, archived_at) on public.notifications to authenticated;
-- Browser clients can list their journal; modifications remain service-role only.
revoke insert, update, delete on public.notification_deliveries from authenticated, anon;
revoke insert, delete on public.notifications from authenticated, anon;

-- Authenticated user can ask the server to enqueue a delivery to OWN registered device.
create or replace function public.notification_send_test(device_id uuid)
returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
declare uid uuid; notification_id uuid;
begin
 uid:=auth.uid();
 if uid is null then raise exception 'Unauthorized'; end if;
 if not exists(select 1 from public.notification_subscriptions where id=device_id and user_id=uid and enabled) then
   raise exception 'Device not found';
 end if;
 insert into public.notifications(user_id,occurrence_at,title,body,priority)
 values(uid,now(),'LIFE OS — тест','Проверка Web Push на этом устройстве','normal') returning id into notification_id;
 insert into public.notification_deliveries(notification_id,subscription_id) values(notification_id,device_id);
 return notification_id;
end $$;
revoke all on function public.notification_send_test(uuid) from public,anon;
grant execute on function public.notification_send_test(uuid) to authenticated;
