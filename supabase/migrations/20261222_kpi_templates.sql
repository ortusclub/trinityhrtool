-- Reusable KPI templates (start of the KPI library). Shared: any manager or
-- HR can use any template; the creator or HR can delete it. Read and written
-- only through the app's API (service role), so no client policies.
CREATE TABLE IF NOT EXISTS public.kpi_templates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  items JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.kpi_templates ENABLE ROW LEVEL SECURITY;

-- KPI library (2026-12-22): templates are made and edited by HR in Manage.
ALTER TABLE public.kpi_templates ADD COLUMN IF NOT EXISTS description TEXT;

-- Library tags (2026-12-22): which department / role a template is for.
-- NULL = any. department matches users.department.
ALTER TABLE public.kpi_templates
  ADD COLUMN IF NOT EXISTS department TEXT,
  ADD COLUMN IF NOT EXISTS role TEXT;
