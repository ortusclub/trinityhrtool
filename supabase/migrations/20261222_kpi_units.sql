-- KPI components are scored by the app from the result, not typed in.
--   achievement = (actual - start) / (target - start)   (works both ways:
--   lower-is-better has start > target), floored at 0, may exceed 100%.
--   points = min(achievement, 100%) × weight.
-- Unit types: number (custom label), percent, currency (code), pass/fail.
ALTER TABLE public.kpi_items
  ADD COLUMN IF NOT EXISTS unit_type TEXT NOT NULL DEFAULT 'number'
    CHECK (unit_type IN ('number', 'percent', 'currency', 'pass_fail')),
  ADD COLUMN IF NOT EXISTS start_value NUMERIC NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS direction TEXT NOT NULL DEFAULT 'higher'
    CHECK (direction IN ('higher', 'lower')),
  ADD COLUMN IF NOT EXISTS currency TEXT,
  ADD COLUMN IF NOT EXISTS recorded_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS recorded_at TIMESTAMPTZ,
  DROP COLUMN IF EXISTS score,
  DROP COLUMN IF EXISTS scored_by,
  DROP COLUMN IF EXISTS scored_at;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'kpi_items' AND column_name = 'score_note') THEN
    ALTER TABLE public.kpi_items RENAME COLUMN score_note TO note;
  END IF;
END $$;
