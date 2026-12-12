alter table public.inventory_items add column if not exists icon text;
notify pgrst, 'reload schema';
