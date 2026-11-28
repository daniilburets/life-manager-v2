BEGIN;
ALTER TABLE public.daily_habits
 ADD COLUMN IF NOT EXISTS project_id uuid REFERENCES public.projects(id),
 ADD COLUMN IF NOT EXISTS reward_xp numeric(10,2) NOT NULL DEFAULT 0,
 ADD COLUMN IF NOT EXISTS reward_sapphires numeric(10,2) NOT NULL DEFAULT 0;
ALTER TABLE public.abstinence_streaks
 ADD COLUMN IF NOT EXISTS reward_xp numeric(10,2) NOT NULL DEFAULT 0,
 ADD COLUMN IF NOT EXISTS reward_sapphires numeric(10,2) NOT NULL DEFAULT 0;
COMMIT;
