-- HR-managed leave types (Leave Settings page). Seeds the 8 existing types
-- unchanged, then lets leave_requests accept any type in this table instead
-- of a fixed enum list. Applied by hand in Supabase; safe to re-run.
CREATE TABLE IF NOT EXISTS public.leave_types (
  key TEXT PRIMARY KEY CHECK (key ~ '^[a-z][a-z0-9_]*$'),
  label TEXT NOT NULL,
  universal BOOLEAN NOT NULL DEFAULT false,   -- everyone can file it, no plan needed
  no_negative BOOLEAN NOT NULL DEFAULT false, -- refuse filing/approval past the balance
  active BOOLEAN NOT NULL DEFAULT true,       -- false = retired (history kept)
  sort_order INT NOT NULL DEFAULT 100,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO public.leave_types (key, label, universal, no_negative, sort_order) VALUES
  ('anniversary', 'Anniversary Leave', true, true, 10),
  ('annual', 'Annual Leave', true, false, 20),
  ('birthday', 'Birthday Leave', true, true, 30),
  ('cto', 'CTO Leave', true, true, 40),
  ('trinity', 'Trinity Leave', true, false, 50),
  ('maternity_paternity', 'Maternity/Paternity Leave', false, false, 60),
  ('solo_parent', 'Solo Parent Leave', false, false, 70),
  ('bereavement', 'Bereavement Leave', false, false, 80)
ON CONFLICT (key) DO NOTHING;

ALTER TABLE public.leave_types ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS leave_types_read ON public.leave_types;
CREATE POLICY leave_types_read ON public.leave_types FOR SELECT TO authenticated USING (true);
-- Writes go through the HR-only API with the service key; no write policy.

-- Any column still typed with the old fixed list becomes plain text.
DO $$
DECLARE c RECORD;
BEGIN
  FOR c IN
    SELECT table_name, column_name
    FROM information_schema.columns
    WHERE table_schema = 'public' AND udt_name = 'leave_type'
  LOOP
    EXECUTE format('ALTER TABLE public.%I ALTER COLUMN %I TYPE TEXT USING %I::text',
                   c.table_name, c.column_name, c.column_name);
  END LOOP;
END $$;

-- Requests must use a known leave type.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'leave_requests_leave_type_fkey') THEN
    ALTER TABLE public.leave_requests
      ADD CONSTRAINT leave_requests_leave_type_fkey
      FOREIGN KEY (leave_type) REFERENCES public.leave_types (key) ON UPDATE CASCADE;
  END IF;
END $$;
