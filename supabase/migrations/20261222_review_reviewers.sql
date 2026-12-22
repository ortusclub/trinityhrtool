-- Assigned reviewers per review: one primary (defaults to the direct manager
-- when the cycle is created) plus any number of additional reviewers. Each
-- reviewer writes their own responses; the review's score is the average of
-- all submitted reviewers' ratings. Replaces reviews.manager_responses /
-- manager_submitted_at / manager_reviewer_id (left in place, unused; no
-- reviews existed when this was added).
--
-- Confidentiality: a review is readable only by the reviewee and the
-- reviewers currently assigned to it. Removing a reviewer removes access.
-- App writes go through the API with the service-role client.

CREATE TABLE IF NOT EXISTS public.review_reviewers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  review_id UUID NOT NULL REFERENCES public.reviews(id) ON DELETE CASCADE,
  reviewer_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'primary' CHECK (role IN ('primary', 'additional')),
  responses JSONB NOT NULL DEFAULT '{}'::jsonb,
  submitted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (review_id, reviewer_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS review_reviewers_one_primary
  ON public.review_reviewers (review_id) WHERE role = 'primary';
CREATE INDEX IF NOT EXISTS review_reviewers_reviewer
  ON public.review_reviewers (reviewer_id);

ALTER TABLE public.review_reviewers ENABLE ROW LEVEL SECURITY;

-- Reviewer rows: visible to the reviewee and to anyone assigned to the same
-- review. SECURITY DEFINER helper avoids RLS recursion on the self-join.
CREATE OR REPLACE FUNCTION public.is_assigned_reviewer(p_review_id UUID)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.review_reviewers
    WHERE review_id = p_review_id AND reviewer_id = auth.uid()
  );
$$;

DROP POLICY IF EXISTS review_reviewers_read ON public.review_reviewers;
CREATE POLICY review_reviewers_read ON public.review_reviewers
  FOR SELECT USING (
    public.is_assigned_reviewer(review_id)
    OR EXISTS (
      SELECT 1 FROM public.reviews r
      WHERE r.id = review_reviewers.review_id AND r.employee_id = auth.uid()
    )
  );

-- Reviews: reviewee + currently assigned reviewers only.
DROP POLICY IF EXISTS reviews_read ON public.reviews;
CREATE POLICY reviews_read ON public.reviews
  FOR SELECT USING (
    employee_id = auth.uid()
    OR public.is_assigned_reviewer(id)
  );
