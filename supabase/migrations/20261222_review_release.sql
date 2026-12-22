-- HR can release a review's reviewer scores before the review is complete
-- (one person, a manager's team, or the whole cycle). Releasing locks the
-- reviewers' side; the reviewee sees the score once their self review is in
-- (or their own deadline passes). Complete reviews still show automatically.
ALTER TABLE public.reviews
  ADD COLUMN IF NOT EXISTS released_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS released_by UUID REFERENCES public.users(id) ON DELETE SET NULL;
