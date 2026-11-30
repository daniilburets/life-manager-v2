BEGIN;
ALTER TABLE public.daily_habits
 ADD COLUMN IF NOT EXISTS consumable_id uuid REFERENCES public.inventory_items(id),
 ADD COLUMN IF NOT EXISTS consumable_quantity numeric(10,2) NOT NULL DEFAULT 0;
ALTER TABLE public.daily_habit_logs
 ADD COLUMN IF NOT EXISTS effect_revision integer NOT NULL DEFAULT 0,
 ADD COLUMN IF NOT EXISTS applied_xp numeric(10,2) NOT NULL DEFAULT 0,
 ADD COLUMN IF NOT EXISTS applied_sapphires numeric(10,2) NOT NULL DEFAULT 0,
 ADD COLUMN IF NOT EXISTS applied_consumable_id uuid REFERENCES public.inventory_items(id),
 ADD COLUMN IF NOT EXISTS applied_consumable_quantity numeric(10,2) NOT NULL DEFAULT 0;

-- Existing historical completions have zero applied effects. No retroactive awards.
-- Invoker security: existing RLS plus explicit owner filters.
CREATE OR REPLACE FUNCTION public.set_habit_completion(
 p_habit_id uuid, p_date date, p_status text, p_expected_revision integer
) RETURNS public.daily_habit_logs
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
 uid uuid := auth.uid();
 h public.daily_habits%ROWTYPE;
 l public.daily_habit_logs%ROWTYPE;
 item public.inventory_items%ROWTYPE;
 metric public.game_metrics%ROWTYPE;
 xp numeric := 0;
 sapphires numeric := 0;
 amount numeric := 0;
 item_id uuid;
 direction integer;
 metric_code text;
 metric_delta numeric;
 next_value numeric;
BEGIN
 IF uid IS NULL THEN RAISE EXCEPTION 'Требуется авторизация'; END IF;
 IF p_date IS NULL OR p_status IS NULL OR p_status NOT IN ('done','skipped') OR p_expected_revision IS NULL OR p_expected_revision<0 THEN
   RAISE EXCEPTION 'Некорректная отметка';
 END IF;
 -- Serialize completion transactions belonging to this user, including first insert.
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(uid::text, 0));
 SELECT * INTO h FROM public.daily_habits WHERE id=p_habit_id AND user_id=uid AND NOT is_deleted FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Привычка недоступна'; END IF;
 SELECT * INTO l FROM public.daily_habit_logs WHERE habit_id=p_habit_id AND log_date=p_date AND user_id=uid FOR UPDATE;
 -- Desired-state retries with unchanged status do not mutate anything.
 IF l.id IS NOT NULL AND NOT l.is_deleted AND l.status=p_status THEN RETURN l; END IF;
 IF COALESCE(l.effect_revision,0)<>p_expected_revision THEN RAISE EXCEPTION 'Отметка изменилась на другом устройстве. Повторите действие.'; END IF;
 IF p_status='done' THEN
   direction:=1;
   xp:=COALESCE(h.reward_xp,0); sapphires:=COALESCE(h.reward_sapphires,0);
   item_id:=h.consumable_id;
   amount:=CASE WHEN item_id IS NULL THEN 0 ELSE COALESCE(h.consumable_quantity,0) END;
 ELSE
   direction:=-1;
   IF l.id IS NOT NULL AND NOT l.is_deleted AND l.status='done' THEN
     xp:=l.applied_xp; sapphires:=l.applied_sapphires; item_id:=l.applied_consumable_id; amount:=l.applied_consumable_quantity;
   END IF;
 END IF;
 IF xp<0 OR sapphires<0 OR amount<0 OR (item_id IS NOT NULL AND amount<=0) OR xp::text IN ('NaN','Infinity','-Infinity') OR sapphires::text IN ('NaN','Infinity','-Infinity') OR amount::text IN ('NaN','Infinity','-Infinity') THEN
   RAISE EXCEPTION 'Некорректная настройка награды или расходника';
 END IF;
 IF item_id IS NOT NULL THEN
   SELECT * INTO item FROM public.inventory_items WHERE id=item_id AND user_id=uid AND NOT is_deleted FOR UPDATE;
   IF NOT FOUND OR (direction=1 AND NOT item.is_consumable) THEN RAISE EXCEPTION 'Связанный расходник недоступен'; END IF;
   IF item.quantity-direction*amount<0 THEN RAISE EXCEPTION 'Недостаточно расходника: %',item.name; END IF;
   UPDATE public.inventory_items SET quantity=quantity-direction*amount WHERE id=item_id AND user_id=uid;
 END IF;
 FOREACH metric_code IN ARRAY ARRAY['xp','sapphires'] LOOP
   metric_delta:=CASE WHEN metric_code='xp' THEN xp ELSE sapphires END;
   IF metric_delta=0 THEN CONTINUE; END IF;
   SELECT * INTO metric FROM public.game_metrics WHERE user_id=uid AND code=metric_code AND NOT is_deleted FOR UPDATE;
   IF NOT FOUND THEN RAISE EXCEPTION 'Игровая метрика недоступна: %',metric_code; END IF;
   next_value:=metric.current_value+direction*metric_delta;
   IF (metric.min_value IS NOT NULL AND next_value<metric.min_value) OR (metric.max_value IS NOT NULL AND next_value>metric.max_value) THEN
     RAISE EXCEPTION 'Недостаточно баланса или превышен лимит: %',metric_code;
   END IF;
   UPDATE public.game_metrics SET current_value=next_value WHERE id=metric.id AND user_id=uid;
 END LOOP;
 INSERT INTO public.daily_habit_logs (id,user_id,habit_id,log_date,status,is_deleted,effect_revision,applied_xp,applied_sapphires,applied_consumable_id,applied_consumable_quantity)
 VALUES (COALESCE(l.id,gen_random_uuid()),uid,p_habit_id,p_date,p_status,false,p_expected_revision+1,CASE WHEN direction=1 THEN xp ELSE 0 END,CASE WHEN direction=1 THEN sapphires ELSE 0 END,CASE WHEN direction=1 THEN item_id ELSE NULL END,CASE WHEN direction=1 THEN amount ELSE 0 END)
 ON CONFLICT (user_id,habit_id,log_date) DO UPDATE SET status=EXCLUDED.status,is_deleted=false,effect_revision=EXCLUDED.effect_revision,applied_xp=EXCLUDED.applied_xp,applied_sapphires=EXCLUDED.applied_sapphires,applied_consumable_id=EXCLUDED.applied_consumable_id,applied_consumable_quantity=EXCLUDED.applied_consumable_quantity
 RETURNING * INTO l;
 RETURN l;
END;
$$;
REVOKE ALL ON FUNCTION public.set_habit_completion(uuid,date,text,integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_habit_completion(uuid,date,text,integer) TO authenticated;
COMMIT;
