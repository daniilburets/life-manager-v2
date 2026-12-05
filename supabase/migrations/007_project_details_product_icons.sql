ALTER TABLE public.projects ADD COLUMN IF NOT EXISTS ideal_result text, ADD COLUMN IF NOT EXISTS smart_description text, ADD COLUMN IF NOT EXISTS project_comments text;
ALTER TABLE public.product_directory ADD COLUMN IF NOT EXISTS icon text;
