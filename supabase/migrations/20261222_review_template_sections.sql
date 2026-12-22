-- Review templates become Google-Forms-style: sections, each answered by a
-- specific persona (reviewee / reviewers / both), holding typed questions
-- (single/multiple choice, short/long text, likert, rating). Stored as JSON:
--   [{ id, title, description, audience, questions: [{ id, text, description,
--      type, required, options?, labels?, max? }] }]
-- Replaces the old flat review_form_templates.questions list (left in place,
-- unused; no templates existed when this was added).
ALTER TABLE public.review_form_templates
  ADD COLUMN IF NOT EXISTS sections JSONB NOT NULL DEFAULT '[]'::jsonb;
