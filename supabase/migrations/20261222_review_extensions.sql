-- Per-person due date extensions. Each WRITER on a review has their own
-- deadline: the reviewee's self review (reviews.self_due_date) and each
-- assigned reviewer (review_reviewers.due_date). NULL = use the cycle's
-- due date (review_cycles.end_date). Deadlines end at 23:59 in the writer's
-- own timezone, same as the cycle date.
ALTER TABLE public.reviews ADD COLUMN IF NOT EXISTS self_due_date DATE;
ALTER TABLE public.review_reviewers ADD COLUMN IF NOT EXISTS due_date DATE;

-- Extension requests: the reviewee and each reviewer can ask separately;
-- HR approves (optionally with a different date) or declines on the cycle
-- page. Writes go through the API with the service-role client.
CREATE TABLE IF NOT EXISTS public.review_extension_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  review_id UUID NOT NULL REFERENCES public.reviews(id) ON DELETE CASCADE,
  requester_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  part TEXT NOT NULL CHECK (part IN ('self', 'reviewer')),
  requested_until DATE NOT NULL,
  reason TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'declined')),
  approved_until DATE,
  decided_by UUID REFERENCES public.users(id),
  decided_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS review_extension_one_pending
  ON public.review_extension_requests (review_id, requester_id) WHERE status = 'pending';

ALTER TABLE public.review_extension_requests ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS review_extension_requests_read ON public.review_extension_requests;
CREATE POLICY review_extension_requests_read ON public.review_extension_requests
  FOR SELECT USING (
    requester_id = auth.uid()
    OR public.get_user_role() IN ('hr_support', 'hr_admin', 'super_admin')
  );
