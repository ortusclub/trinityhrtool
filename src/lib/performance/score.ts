import type { ReviewResponses, ReviewSection } from "@/types/database";
import { isScored, sectionsFor } from "@/lib/performance/template";

/**
 * A review score is a points total: the sum of a writer's scored answers
 * (rating value, or likert point) out of the sum of each question's top
 * point. The standard template has 20 questions rated 0–5, so it scores out
 * of 100. Unanswered questions count as 0 (scored questions are required).
 */
export type Score = { value: number; total: number };

function top(q: ReviewSection["questions"][number]): number {
  if (q.type === "likert") return (q.labels ?? []).length || 5;
  return q.max ?? 5;
}

/** One writer's points on the sections they answer. Null if nothing scored was answered. */
export function writerScore(
  sections: ReviewSection[],
  who: "self" | "reviewer",
  responses: ReviewResponses | null | undefined
): Score | null {
  const qs = sectionsFor(sections, who)
    .flatMap((s) => s.questions)
    .filter(isScored);
  let value = 0;
  let total = 0;
  let answered = 0;
  for (const q of qs) {
    total += top(q);
    const v = responses?.[q.id]?.value;
    if (typeof v === "number") {
      value += v;
      answered++;
    }
  }
  return answered === 0 || total === 0 ? null : { value, total };
}

/** The review score: the average of every SUBMITTED reviewer's points total. */
export function reviewerScore(
  sections: ReviewSection[],
  submitted: (ReviewResponses | null | undefined)[]
): (Score & { count: number }) | null {
  const scores = submitted
    .map((r) => writerScore(sections, "reviewer", r))
    .filter((s): s is Score => s !== null);
  if (scores.length === 0) return null;
  const value = scores.reduce((a, s) => a + s.value, 0) / scores.length;
  return { value, total: scores[0].total, count: scores.length };
}

export function formatScore(s: Score): string {
  const v = Number.isInteger(s.value) ? String(s.value) : s.value.toFixed(1);
  return `${v} / ${s.total}`;
}

/** Average of the numeric answers to one question across responses (null if none). */
export function averageAnswer(
  questionId: string,
  responses: (ReviewResponses | null | undefined)[]
): number | null {
  const vals = responses
    .map((r) => r?.[questionId]?.value)
    .filter((v): v is number => typeof v === "number");
  return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
}
