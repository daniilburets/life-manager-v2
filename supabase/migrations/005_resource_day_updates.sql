-- Additive migration; existing rows are preserved.
ALTER TABLE public.product_directory ADD COLUMN IF NOT EXISTS photo_url TEXT;
ALTER TABLE public.inventory_items ADD COLUMN IF NOT EXISTS expiration_date DATE;
CREATE TABLE IF NOT EXISTS public.inventory_categories (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(), user_id UUID NOT NULL DEFAULT auth.uid(),
 name TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now(), is_deleted BOOLEAN NOT NULL DEFAULT false
);
ALTER TABLE public.inventory_categories ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS owner_all ON public.inventory_categories;
CREATE POLICY owner_all ON public.inventory_categories FOR ALL TO authenticated USING (auth.uid()=user_id) WITH CHECK (auth.uid()=user_id);
GRANT SELECT,INSERT,UPDATE,DELETE ON public.inventory_categories TO authenticated;
