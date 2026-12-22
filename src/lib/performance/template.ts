import type {
  ReviewAnswerValue,
  ReviewAudience,
  ReviewQuestion,
  ReviewQuestionType,
  ReviewResponses,
  ReviewSection,
} from "@/types/database";

export const AUDIENCE_LABEL: Record<ReviewAudience, string> = {
  self: "Reviewee only",
  reviewer: "Reviewers only",
  both: "Reviewee and reviewers",
};

export const QUESTION_TYPE_LABEL: Record<ReviewQuestionType, string> = {
  single_choice: "Single choice",
  multiple_choice: "Multiple choice",
  short_text: "Short answer",
  long_text: "Paragraph",
  likert: "Likert scale",
  rating: "Rating",
};

export const DEFAULT_LIKERT = [
  "Strongly disagree",
  "Disagree",
  "Neutral",
  "Agree",
  "Strongly agree",
];

/** Likert and rating answers feed the score; choice/text are context only. */
export const isScored = (q: ReviewQuestion) => q.type === "likert" || q.type === "rating";

/** Sections a given writer fills in. */
export function sectionsFor(sections: ReviewSection[], who: "self" | "reviewer"): ReviewSection[] {
  return sections.filter((s) => s.audience === "both" || s.audience === who);
}

export function isAnswered(q: ReviewQuestion, v: ReviewAnswerValue | undefined): boolean {
  if (v === null || v === undefined) return false;
  if (Array.isArray(v)) return v.length > 0;
  if (typeof v === "string") return v.trim().length > 0;
  return true;
}

/** Required questions this writer hasn't answered (used to block submit). */
export function missingRequired(
  sections: ReviewSection[],
  who: "self" | "reviewer",
  responses: ReviewResponses
): ReviewQuestion[] {
  return sectionsFor(sections, who)
    .flatMap((s) => s.questions)
    .filter(
      (q) =>
        (q.required && !isAnswered(q, responses[q.id]?.value)) ||
        (q.allowComment && q.commentRequired && !(responses[q.id]?.comment ?? "").trim())
    );
}

/** Cleans + validates a template's sections from the builder. Returns an error string or the cleaned sections. */
export function validateSections(input: unknown): { sections: ReviewSection[] } | { error: string } {
  if (!Array.isArray(input) || input.length === 0) return { error: "Add at least one section" };
  const sections: ReviewSection[] = [];
  for (const [si, raw] of input.entries()) {
    const s = raw as Partial<ReviewSection>;
    const title = (s.title ?? "").trim();
    if (!title) return { error: `Section ${si + 1} needs a title` };
    if (!["self", "reviewer", "both"].includes(s.audience as string)) {
      return { error: `Choose who answers "${title}"` };
    }
    const questions: ReviewQuestion[] = [];
    for (const [qi, rq] of (s.questions ?? []).entries()) {
      const q = rq as Partial<ReviewQuestion>;
      const text = (q.text ?? "").trim();
      if (!text) return { error: `Question ${qi + 1} in "${title}" needs text` };
      if (!(q.type && q.type in QUESTION_TYPE_LABEL)) {
        return { error: `Pick a type for "${text}"` };
      }
      const clean: ReviewQuestion = {
        id: q.id || crypto.randomUUID(),
        text,
        type: q.type,
        required: q.required !== false,
      };
      if (q.allowComment) {
        clean.allowComment = true;
        if (q.commentRequired) clean.commentRequired = true;
      }
      const desc = (q.description ?? "").trim();
      if (desc) clean.description = desc;
      if (q.type === "single_choice" || q.type === "multiple_choice") {
        const options = (q.options ?? []).map((o) => o.trim()).filter(Boolean);
        if (options.length < 2) return { error: `"${text}" needs at least two options` };
        clean.options = options;
      }
      if (q.type === "likert") {
        const labels = (q.labels ?? DEFAULT_LIKERT).map((l) => l.trim());
        if (labels.length < 2 || labels.some((l) => !l)) {
          return { error: `"${text}" needs a label for every point on the scale` };
        }
        clean.labels = labels;
      }
      if (q.type === "rating") {
        const min = Math.round(Number(q.min ?? 1));
        const max = Math.round(Number(q.max ?? 5));
        if (!Number.isFinite(min) || !Number.isFinite(max)) {
          return { error: `"${text}" needs a start and end number for its scale` };
        }
        if (min < 0 || max > 100 || max <= min) {
          return { error: `"${text}": the scale must run from a lower to a higher number, between 0 and 100` };
        }
        clean.min = min;
        clean.max = max;
        const lo = (q.minLabel ?? "").trim();
        const hi = (q.maxLabel ?? "").trim();
        if (lo) clean.minLabel = lo;
        if (hi) clean.maxLabel = hi;
      }
      questions.push(clean);
    }
    if (questions.length === 0) return { error: `"${title}" needs at least one question` };
    const section: ReviewSection = {
      id: s.id || crypto.randomUUID(),
      title,
      audience: s.audience as ReviewAudience,
      questions,
    };
    const sdesc = (s.description ?? "").trim();
    if (sdesc) section.description = sdesc;
    sections.push(section);
  }
  return { sections };
}
