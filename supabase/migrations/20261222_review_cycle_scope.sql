-- Review cycles: add "scope" (the period a cycle covers, e.g. "Q1 2027",
-- "Full year 2027", "Probation"). The self/manager/peer due-date columns are
-- no longer used by the app (cycles open and close on start_date/end_date)
-- but are left in place; they're nullable and empty.
ALTER TABLE public.review_cycles ADD COLUMN IF NOT EXISTS scope TEXT;
