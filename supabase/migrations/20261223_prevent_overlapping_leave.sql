-- One leave per day per person, whatever the leave type or where it was filed
-- from (form, HR on-behalf, admin, edit, bulk, CSV import, approval).
--   * A full day can't overlap any pending/approved leave.
--   * Two half days on one date must be opposite halves (am + pm).
--   * A full-day range can't end before it starts.
-- Weekends are ignored. Existing duplicates are left alone; they only trip
-- this if someone edits their dates or approves a pending duplicate.
CREATE OR REPLACE FUNCTION public.prevent_overlapping_leave()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  new_end DATE;
  r RECORD;
  d DATE;
  r_end DATE;
  label TEXT;
BEGIN
  IF NEW.status NOT IN ('pending', 'approved') THEN
    RETURN NEW;
  END IF;

  -- A full-day range can't end before it starts (e.g. Dec 21 -> Sep 24).
  IF NEW.leave_duration <> 'half_day' AND NEW.end_date < NEW.start_date THEN
    RAISE EXCEPTION 'The end date (%) is before the start date (%). End date must be on or after the start date.',
      to_char(NEW.end_date, 'Mon FMDD, YYYY'), to_char(NEW.start_date, 'Mon FMDD, YYYY')
      USING ERRCODE = 'P0001';
  END IF;

  -- Serialise filings per person so two quick submits can't both slip in.
  PERFORM pg_advisory_xact_lock(hashtext('leave:' || NEW.employee_id::text));

  new_end := CASE WHEN NEW.leave_duration = 'half_day' THEN NEW.start_date ELSE NEW.end_date END;

  FOR r IN
    SELECT id, leave_type, status, start_date, end_date, leave_duration, half_day_period
    FROM public.leave_requests
    WHERE employee_id = NEW.employee_id
      AND id IS DISTINCT FROM NEW.id
      AND status IN ('pending', 'approved')
      AND start_date <= new_end
      AND (CASE WHEN leave_duration = 'half_day' THEN start_date ELSE end_date END) >= NEW.start_date
    ORDER BY start_date
  LOOP
    r_end := CASE WHEN r.leave_duration = 'half_day' THEN r.start_date ELSE r.end_date END;
    d := GREATEST(NEW.start_date, r.start_date);
    WHILE d <= LEAST(new_end, r_end) LOOP
      IF EXTRACT(ISODOW FROM d) < 6 THEN
        -- Opposite halves of the same day are fine.
        IF NOT (NEW.leave_duration = 'half_day' AND r.leave_duration = 'half_day'
                AND NEW.half_day_period IS NOT NULL AND r.half_day_period IS NOT NULL
                AND NEW.half_day_period <> r.half_day_period) THEN
          label := CASE r.leave_type::text
                     WHEN 'cto' THEN 'CTO'
                     ELSE initcap(replace(r.leave_type::text, '_', ' ')) || ' leave'
                   END;
          IF r.leave_duration = 'half_day' THEN
            RAISE EXCEPTION 'There''s already a % half day of % (%) on %. Only the % half of that day can still be filed.',
              CASE r.half_day_period WHEN 'am' THEN 'morning' ELSE 'afternoon' END,
              label, r.status, to_char(d, 'FMDay, Mon FMDD, YYYY'),
              CASE r.half_day_period WHEN 'am' THEN 'afternoon' ELSE 'morning' END
              USING ERRCODE = 'P0001';
          ELSE
            RAISE EXCEPTION 'There''s already % (%) on %. Only one leave can be filed per day.',
              label, r.status, to_char(d, 'FMDay, Mon FMDD, YYYY')
              USING ERRCODE = 'P0001';
          END IF;
        END IF;
      END IF;
      d := d + 1;
    END LOOP;
  END LOOP;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS leave_requests_no_overlap ON public.leave_requests;
CREATE TRIGGER leave_requests_no_overlap
  BEFORE INSERT OR UPDATE OF start_date, end_date, leave_duration, half_day_period, status, employee_id
  ON public.leave_requests
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_overlapping_leave();
