-- KPIs (rebuilt 2026-12-22). A manager gives a direct report a SET of KPIs
-- for a period (a quarter, half, year or month). Each set has weighted
-- components with a target; the manager records the actual result and a
-- score out of 100 per component. Set score = weighted average.
-- The old kpi_definitions / kpi_assignments / kpi_updates tables are left
-- untouched (empty, unused).

CREATE TABLE IF NOT EXISTS public.kpi_sets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  period_label TEXT NOT NULL,          -- "Q1 2027", "H2 2027", "Annual 2027", "Jan 2027"
  period_start DATE NOT NULL,
  period_end DATE NOT NULL,
  created_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (employee_id, period_label)
);

CREATE TABLE IF NOT EXISTS public.kpi_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  set_id UUID NOT NULL REFERENCES public.kpi_sets(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT,
  unit TEXT,
  target NUMERIC,
  weight NUMERIC NOT NULL DEFAULT 0,   -- percent; a set's weights add to 100
  actual NUMERIC,
  score NUMERIC CHECK (score IS NULL OR (score >= 0 AND score <= 100)),
  score_note TEXT,
  scored_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  scored_at TIMESTAMPTZ,
  sort_order INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS kpi_items_set_idx ON public.kpi_items(set_id);
CREATE INDEX IF NOT EXISTS kpi_sets_employee_idx ON public.kpi_sets(employee_id);

-- Reads: the employee, their direct manager, and HR. Writes go through the
-- app's API routes (service role), which check the same rules.
ALTER TABLE public.kpi_sets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.kpi_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS kpi_sets_read ON public.kpi_sets;
CREATE POLICY kpi_sets_read ON public.kpi_sets FOR SELECT USING (
  employee_id = auth.uid()
  OR EXISTS (SELECT 1 FROM public.users u WHERE u.id = kpi_sets.employee_id AND u.manager_id = auth.uid())
  OR public.get_user_role() IN ('hr_support', 'hr_admin', 'super_admin')
);

DROP POLICY IF EXISTS kpi_items_read ON public.kpi_items;
CREATE POLICY kpi_items_read ON public.kpi_items FOR SELECT USING (
  EXISTS (
    SELECT 1 FROM public.kpi_sets s
    JOIN public.users u ON u.id = s.employee_id
    WHERE s.id = kpi_items.set_id
      AND (s.employee_id = auth.uid() OR u.manager_id = auth.uid()
           OR public.get_user_role() IN ('hr_support', 'hr_admin', 'super_admin'))
  )
);
