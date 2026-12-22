-- KPIs (2026-12-22): anyone above an employee in their reporting line (not
-- just the direct manager) can see their KPIs. The app's API applies the same
-- rule for edits; these policies cover direct reads.
CREATE OR REPLACE FUNCTION public.kpi_is_above(emp UUID)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH RECURSIVE chain(id, depth) AS (
    SELECT manager_id, 1 FROM public.users WHERE id = emp
    UNION ALL
    SELECT u.manager_id, c.depth + 1
    FROM public.users u JOIN chain c ON u.id = c.id
    WHERE c.depth < 20
  )
  SELECT EXISTS (SELECT 1 FROM chain WHERE id = auth.uid());
$$;

DROP POLICY IF EXISTS kpi_sets_read ON public.kpi_sets;
CREATE POLICY kpi_sets_read ON public.kpi_sets FOR SELECT USING (
  employee_id = auth.uid()
  OR public.kpi_is_above(employee_id)
  OR public.get_user_role() IN ('hr_support', 'hr_admin', 'super_admin')
);

DROP POLICY IF EXISTS kpi_items_read ON public.kpi_items;
CREATE POLICY kpi_items_read ON public.kpi_items FOR SELECT USING (
  EXISTS (
    SELECT 1 FROM public.kpi_sets s
    WHERE s.id = kpi_items.set_id
      AND (s.employee_id = auth.uid() OR public.kpi_is_above(s.employee_id)
           OR public.get_user_role() IN ('hr_support', 'hr_admin', 'super_admin'))
  )
);
