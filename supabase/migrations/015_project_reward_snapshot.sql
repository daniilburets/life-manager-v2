ALTER TABLE public.projects ADD COLUMN IF NOT EXISTS earned_reward jsonb;

-- Old completed projects had no award ledger. Keep a visual record, but do
-- not alter balances or treat old amounts as confirmed payments.
UPDATE public.projects
SET earned_reward=jsonb_build_object(
  'title', coalesce(nullif(btrim(virtual_reward_title), ''), name),
  'image_url', nullif(btrim(virtual_reward_image_url), ''),
  'xp', coalesce(reward_xp, 0),
  'sapphires', coalesce(reward_sapphires, 0),
  'earned_at', updated_at,
  'legacy', true
)
WHERE status='completed' AND entity_kind='project' AND NOT is_deleted
  AND earned_reward IS NULL
  AND (nullif(btrim(virtual_reward_title), '') IS NOT NULL OR nullif(btrim(virtual_reward_image_url), '') IS NOT NULL
    OR reward_xp > 0 OR reward_sapphires > 0);

NOTIFY pgrst, 'reload schema';
