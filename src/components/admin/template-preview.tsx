"use client";

import { useState } from "react";
import { X } from "lucide-react";
import type { ReviewAnswerValue, ReviewResponses, ReviewSection } from "@/types/database";
import { AUDIENCE_LABEL, sectionsFor } from "@/lib/performance/template";
import { AnswerInput } from "@/components/performance/review-form";

/**
 * A full-screen preview of a template as the reviewee or a reviewer would
 * fill it in. Answers can be tried out but are never saved.
 */
export function TemplatePreview({
  name,
  sections,
  onClose,
}: {
  name: string;
  sections: ReviewSection[];
  onClose: () => void;
}) {
  const [who, setWho] = useState<"self" | "reviewer">("self");
  const [answers, setAnswers] = useState<ReviewResponses>({});
  const shown = sectionsFor(sections, who);
  const setValue = (qid: string, value: ReviewAnswerValue) =>
    setAnswers((a) => ({ ...a, [qid]: { ...a[qid], value } }));

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4">
      <div className="w-full max-w-3xl rounded-xl bg-white shadow-xl">
        <div className="sticky top-0 z-10 flex flex-wrap items-center gap-3 rounded-t-xl border-b border-gray-100 bg-white px-5 py-3">
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-400">Preview</p>
            <p className="truncate text-sm font-semibold text-gray-900">{name || "Untitled template"}</p>
          </div>
          <div className="inline-flex rounded-lg border border-gray-200 p-0.5 text-xs font-medium">
            {(["self", "reviewer"] as const).map((w) => (
              <button
                key={w}
                type="button"
                onClick={() => setWho(w)}
                className={`rounded-md px-2.5 py-1 ${who === w ? "bg-blue-600 text-white" : "text-gray-600 hover:bg-gray-50"}`}
              >
                {w === "self" ? "As the reviewee" : "As a reviewer"}
              </button>
            ))}
          </div>
          <button type="button" onClick={onClose} className="rounded p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700" title="Close preview">
            <X size={16} />
          </button>
        </div>

        <div className="space-y-6 p-5">
          <p className="rounded-lg bg-gray-50 px-3 py-2 text-xs text-gray-500">
            This is what {who === "self" ? "the reviewee" : "each reviewer"} sees. You can try answering;
            nothing is saved.
          </p>
          {shown.length === 0 && (
            <p className="text-sm text-gray-500">
              No sections are answered by {who === "self" ? "the reviewee" : "reviewers"}.
            </p>
          )}
          {shown.map((sec) => (
            <section key={sec.id} className="space-y-3">
              <div className="border-l-4 border-blue-600 pl-3">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-semibold text-gray-900">{sec.title || "Untitled section"}</h3>
                  <span className="rounded-full bg-gray-100 px-2 py-0.5 text-[10px] font-medium text-gray-600">
                    {AUDIENCE_LABEL[sec.audience]}
                  </span>
                </div>
                {sec.description && (
                  <p className="mt-0.5 whitespace-pre-wrap text-xs text-gray-600">{sec.description}</p>
                )}
              </div>
              {sec.questions.map((q) => (
                <div key={q.id} className="rounded-lg border border-gray-200 p-4">
                  <p className="text-sm font-medium text-gray-900">
                    {q.text || "Untitled question"}
                    {q.required && <span className="ml-0.5 text-red-500">*</span>}
                  </p>
                  {q.description && (
                    <p className="mt-0.5 whitespace-pre-wrap text-xs text-gray-500">{q.description}</p>
                  )}
                  <div className="mt-3">
                    <AnswerInput q={q} value={answers[q.id]?.value ?? null} onChange={(v) => setValue(q.id, v)} />
                    {q.allowComment && (
                      <textarea
                        rows={2}
                        placeholder={q.commentRequired ? "Comment (required)" : "Comment (optional)"}
                        className="mt-2 w-full rounded-lg border border-gray-300 px-3 py-1.5 text-sm"
                      />
                    )}
                  </div>
                </div>
              ))}
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
