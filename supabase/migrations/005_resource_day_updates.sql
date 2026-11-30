-- Additive migration; existing rows are preserved.
ALTER TABLE public.product_directory ADD COLUMN IF NOT EXISTS photo_url TEXT;
