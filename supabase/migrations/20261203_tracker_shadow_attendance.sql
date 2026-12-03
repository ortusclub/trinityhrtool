-- Shadow copy of Ortus Tracker daily numbers, kept next to DeskTime for comparison.
--
-- This is a NEW table. It does not change attendance_logs, flags, reports or
-- payroll, and nothing else reads it except the Tracker Compare page. DeskTime
-- stays the source of truth until people are switched over.
--
-- Written only by the tracker-sync job (service role). HR admins and HR support
-- can read it.

CREATE TABLE IF NOT EXISTS public.tracker_attendance_daily (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  date DATE NOT NULL,
  tracker_employee_id UUID,
  timezone TEXT,
  arrived_at TIMESTAMPTZ,
  left_at TIMESTAMPTZ,
  arrived_local TEXT,
  left_local TEXT,
  active_secs INTEGER NOT NULL DEFAULT 0,
  productive_secs INTEGER NOT NULL DEFAULT 0,
  neutral_secs INTEGER NOT NULL DEFAULT 0,
  unproductive_secs INTEGER NOT NULL DEFAULT 0,
  idle_secs INTEGER NOT NULL DEFAULT 0,
  offline_secs INTEGER NOT NULL DEFAULT 0,
  at_work_secs INTEGER NOT NULL DEFAULT 0,
  raw_response JSONB,
  synced_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (employee_id, date)
);

CREATE INDEX IF NOT EXISTS idx_tracker_attendance_date ON public.tracker_attendance_daily(date);

ALTER TABLE public.tracker_attendance_daily ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tracker_attendance_read_hr ON public.tracker_attendance_daily;
CREATE POLICY tracker_attendance_read_hr ON public.tracker_attendance_daily
  FOR SELECT USING (
    public.get_user_role() IN ('hr_admin', 'super_admin', 'hr_support')
  );

-- No insert, update or delete policies: only the service role (the sync job) writes.
