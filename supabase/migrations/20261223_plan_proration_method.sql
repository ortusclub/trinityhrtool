-- Per-plan proration for new joiners: 'daily' (days left in cycle, the old
-- behaviour), 'monthly' (1/12 per month left; joining month counts if on or
-- before the 15th) or 'none' (full amount). Annual plans keep 'daily';
-- every other plan (maternity, paternity, solo parent, bereavement, and the
-- credit-only types) is set to 'none'. Applied by hand in Supabase.
ALTER TABLE public.leave_plans
  ADD COLUMN IF NOT EXISTS proration_method TEXT NOT NULL DEFAULT 'daily';

UPDATE public.leave_plans p
SET proration_method = 'none'
WHERE NOT EXISTS (
  SELECT 1 FROM public.leave_plan_allocations a
  WHERE a.plan_id = p.id AND a.leave_type = 'annual'
);
