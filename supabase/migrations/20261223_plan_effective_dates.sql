-- Dated leave plan assignments (scheduled plan changes). effective_from = first
-- day the plan applies, effective_to = last day; NULL = open-ended, so every
-- existing assignment keeps applying exactly as before. Balances use the plans
-- in effect on the day computed (today, or Dec 31 for a past-year snapshot).
-- Applied by hand in Supabase.
ALTER TABLE public.employee_leave_plans
  ADD COLUMN IF NOT EXISTS effective_from DATE,
  ADD COLUMN IF NOT EXISTS effective_to DATE;

-- Allow the same plan to be assigned again in a later period (history), by
-- swapping any (employee_id, plan_id) unique constraint for one that also
-- includes effective_from.
DO $$
DECLARE c RECORD;
BEGIN
  FOR c IN
    SELECT con.conname
    FROM pg_constraint con
    WHERE con.conrelid = 'public.employee_leave_plans'::regclass
      AND con.contype = 'u'
      AND (SELECT array_agg(att.attname::text ORDER BY att.attname)
           FROM unnest(con.conkey) k
           JOIN pg_attribute att ON att.attrelid = con.conrelid AND att.attnum = k)
          = ARRAY['employee_id', 'plan_id']
  LOOP
    EXECUTE format('ALTER TABLE public.employee_leave_plans DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS employee_leave_plans_emp_plan_from_uniq
  ON public.employee_leave_plans (employee_id, plan_id, COALESCE(effective_from, DATE '0001-01-01'));
