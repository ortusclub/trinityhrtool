"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, Copy, GripVertical, Plus, Trash2, X } from "lucide-react";
import type {
  ReviewAudience,
  ReviewQuestion,
  ReviewQuestionType,
  ReviewSection,
} from "@/types/database";
import {
  AUDIENCE_LABEL,
  DEFAULT_LIKERT,
  QUESTION_TYPE_LABEL,
  isScored,
} from "@/lib/performance/template";

const uid = () => crypto.randomUUID();
const input =
  "w-full rounded-lg border border-gray-300 px-3 py-1.5 text-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500";

export const newQuestion = (type: ReviewQuestionType = "rating"): ReviewQuestion => ({
  id: uid(),
  text: "",
  type,
  required: true,
  // Comments make most sense alongside a score or a pick.
  allowComment: type === "rating" || type === "likert",
  ...(type === "rating" ? { min: 1, max: 5 } : {}),
  ...(type === "likert" ? { labels: [...DEFAULT_LIKERT] } : {}),
  ...(type === "single_choice" || type === "multiple_choice" ? { options: ["", ""] } : {}),
});

export const newSection = (): ReviewSection => ({
  id: uid(),
  title: "",
  audience: "both",
  questions: [newQuestion()],
});

function move<T>(list: T[], i: number, dir: -1 | 1): T[] {
  const j = i + dir;
  if (j < 0 || j >= list.length) return list;
  const next = [...list];
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}

/** What's being dragged. Questions can move within or between sections. */
type Drag =
  | null
  | { kind: "section"; si: number }
  | { kind: "question"; si: number; qi: number };

/** Where it would land: a section slot, or a question slot inside a section. */
type Drop =
  | null
  | { kind: "section"; si: number }
  | { kind: "question"; si: number; qi: number };

/**
 * Google-Forms-style editor for a template's sections and questions. Drag
 * the ⋮⋮ handles to reorder sections, or to move questions within/between
 * sections. Dragging starts only from a handle so text in inputs stays
 * selectable.
 */
export function TemplateBuilder({
  sections,
  onChange,
}: {
  sections: ReviewSection[];
  onChange: (next: ReviewSection[]) => void;
}) {
  const [armed, setArmed] = useState<string | null>(null); // id whose handle is held
  const [drag, setDrag] = useState<Drag>(null);
  const [over, setOver] = useState<Drop>(null);

  const setSection = (i: number, patch: Partial<ReviewSection>) =>
    onChange(sections.map((s, k) => (k === i ? { ...s, ...patch } : s)));

  const endDrag = () => {
    setDrag(null);
    setOver(null);
    setArmed(null);
  };

  const dropSection = (target: number) => {
    if (drag?.kind !== "section" || drag.si === target) return endDrag();
    const next = [...sections];
    const [moved] = next.splice(drag.si, 1);
    next.splice(target, 0, moved);
    onChange(next);
    endDrag();
  };

  /** Move the dragged question to sections[si] at index qi (qi may equal length = end). */
  const dropQuestion = (si: number, qi: number) => {
    if (drag?.kind !== "question") return endDrag();
    const from = sections[drag.si];
    if (drag.si === si && (drag.qi === qi || drag.qi + 1 === qi)) return endDrag();
    if (drag.si !== si && from.questions.length === 1) {
      alert("A section needs at least one question. Add another question there first.");
      return endDrag();
    }
    const q = from.questions[drag.qi];
    const next = sections.map((s) => ({ ...s, questions: [...s.questions] }));
    next[drag.si].questions.splice(drag.qi, 1);
    const insertAt = drag.si === si && drag.qi < qi ? qi - 1 : qi;
    next[si].questions.splice(insertAt, 0, q);
    onChange(next);
    endDrag();
  };

  return (
    <div className="space-y-4">
      {sections.map((s, si) => {
        const sectionOver = drag?.kind === "section" && over?.kind === "section" && over.si === si;
        return (
          <div
            key={s.id}
            draggable={armed === s.id}
            onDragStart={(e) => {
              e.dataTransfer.effectAllowed = "move";
              setDrag({ kind: "section", si });
            }}
            onDragEnd={endDrag}
            onDragOver={(e) => {
              if (drag?.kind !== "section") return;
              e.preventDefault();
              setOver({ kind: "section", si });
            }}
            onDrop={(e) => {
              if (drag?.kind !== "section") return;
              e.preventDefault();
              dropSection(si);
            }}
            className={`overflow-hidden rounded-xl border bg-white shadow-sm transition ${
              drag?.kind === "section" && drag.si === si ? "opacity-40" : ""
            } ${sectionOver && drag?.si !== si ? "border-blue-500 ring-2 ring-blue-300" : "border-gray-200"}`}
          >
            {/* Section header */}
            <div className="space-y-3 border-l-4 border-blue-600 p-4">
              <div className="flex items-center gap-2">
                <DragHandle
                  title="Drag to reorder sections"
                  onArm={() => setArmed(s.id)}
                  onDisarm={() => drag === null && setArmed(null)}
                />
                <span className="rounded-md bg-blue-50 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-blue-700">
                  Section {si + 1} of {sections.length}
                </span>
                <div className="ml-auto flex items-center gap-1 text-gray-400">
                  <IconBtn title="Move up" onClick={() => onChange(move(sections, si, -1))} disabled={si === 0}>
                    <ArrowUp size={14} />
                  </IconBtn>
                  <IconBtn
                    title="Move down"
                    onClick={() => onChange(move(sections, si, 1))}
                    disabled={si === sections.length - 1}
                  >
                    <ArrowDown size={14} />
                  </IconBtn>
                  <IconBtn
                    title="Duplicate section"
                    onClick={() => {
                      const copy: ReviewSection = {
                        ...s,
                        id: uid(),
                        questions: s.questions.map((q) => ({ ...q, id: uid() })),
                      };
                      onChange([...sections.slice(0, si + 1), copy, ...sections.slice(si + 1)]);
                    }}
                  >
                    <Copy size={14} />
                  </IconBtn>
                  <IconBtn
                    title="Delete section"
                    onClick={() => {
                      if (sections.length === 1) return;
                      if (!confirm(`Delete section "${s.title || `Section ${si + 1}`}" and its questions?`)) return;
                      onChange(sections.filter((_, k) => k !== si));
                    }}
                    disabled={sections.length === 1}
                    danger
                  >
                    <Trash2 size={14} />
                  </IconBtn>
                </div>
              </div>
              <input
                value={s.title}
                onChange={(e) => setSection(si, { title: e.target.value })}
                placeholder="Section title, e.g. Core competencies"
                className={`${input} text-base font-semibold`}
              />
              <textarea
                value={s.description ?? ""}
                onChange={(e) => setSection(si, { description: e.target.value })}
                placeholder="Section description (optional)"
                rows={2}
                className={input}
              />
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-medium text-gray-600">Answered by</span>
                <div className="inline-flex rounded-lg border border-gray-300 p-0.5 text-xs">
                  {(["self", "reviewer", "both"] as ReviewAudience[]).map((a) => (
                    <button
                      key={a}
                      type="button"
                      onClick={() => setSection(si, { audience: a })}
                      className={`rounded-md px-2.5 py-1 font-medium ${
                        s.audience === a ? "bg-gray-900 text-white" : "text-gray-600 hover:bg-gray-100"
                      }`}
                    >
                      {AUDIENCE_LABEL[a]}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Questions */}
            <div className="space-y-3 border-t border-gray-100 bg-gray-50/60 p-4">
              {s.questions.map((q, qi) => {
                const isOver =
                  drag?.kind === "question" && over?.kind === "question" && over.si === si && over.qi === qi;
                return (
                  <div
                    key={q.id}
                    draggable={armed === q.id}
                    onDragStart={(e) => {
                      e.stopPropagation();
                      e.dataTransfer.effectAllowed = "move";
                      setDrag({ kind: "question", si, qi });
                    }}
                    onDragEnd={endDrag}
                    onDragOver={(e) => {
                      if (drag?.kind !== "question") return;
                      e.preventDefault();
                      e.stopPropagation();
                      setOver({ kind: "question", si, qi });
                    }}
                    onDrop={(e) => {
                      if (drag?.kind !== "question") return;
                      e.preventDefault();
                      e.stopPropagation();
                      dropQuestion(si, qi);
                    }}
                    className={`relative ${
                      drag?.kind === "question" && drag.si === si && drag.qi === qi ? "opacity-40" : ""
                    }`}
                  >
                    {isOver && <div className="absolute -top-2 left-0 right-0 h-1 rounded bg-blue-500" />}
                    <QuestionEditor
                      q={q}
                      index={qi}
                      count={s.questions.length}
                      onArm={() => setArmed(q.id)}
                      onDisarm={() => drag === null && setArmed(null)}
                      onChange={(next) =>
                        setSection(si, { questions: s.questions.map((x, k) => (k === qi ? next : x)) })
                      }
                      onMove={(dir) => setSection(si, { questions: move(s.questions, qi, dir) })}
                      onDuplicate={() =>
                        setSection(si, {
                          questions: [
                            ...s.questions.slice(0, qi + 1),
                            { ...q, id: uid() },
                            ...s.questions.slice(qi + 1),
                          ],
                        })
                      }
                      onDelete={() =>
                        s.questions.length > 1 &&
                        setSection(si, { questions: s.questions.filter((_, k) => k !== qi) })
                      }
                    />
                  </div>
                );
              })}

              {/* Drop zone at the end of this section (also how a question moves into another section's end). */}
              {drag?.kind === "question" && (
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setOver({ kind: "question", si, qi: s.questions.length });
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    dropQuestion(si, s.questions.length);
                  }}
                  className={`rounded-lg border-2 border-dashed px-3 py-2 text-center text-xs ${
                    over?.kind === "question" && over.si === si && over.qi === s.questions.length
                      ? "border-blue-500 bg-blue-50 text-blue-700"
                      : "border-gray-300 text-gray-400"
                  }`}
                >
                  Drop here to move to the end of “{s.title || `Section ${si + 1}`}”
                </div>
              )}

              <button
                type="button"
                onClick={() => setSection(si, { questions: [...s.questions, newQuestion()] })}
                className="inline-flex items-center gap-1 rounded-lg border border-dashed border-gray-300 bg-white px-3 py-1.5 text-xs font-medium text-gray-700 hover:border-gray-400"
              >
                <Plus size={12} /> Add question
              </button>
            </div>
          </div>
        );
      })}

      <button
        type="button"
        onClick={() => onChange([...sections, newSection()])}
        className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-sm font-medium text-blue-700 hover:bg-blue-100"
      >
        <Plus size={14} /> Add section
      </button>
    </div>
  );
}

function DragHandle({
  title,
  onArm,
  onDisarm,
}: {
  title: string;
  onArm: () => void;
  onDisarm: () => void;
}) {
  return (
    <span
      title={title}
      onMouseDown={onArm}
      onMouseUp={onDisarm}
      onTouchStart={onArm}
      className="cursor-grab rounded p-0.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700 active:cursor-grabbing"
    >
      <GripVertical size={16} />
    </span>
  );
}

function QuestionEditor({
  q,
  index,
  count,
  onArm,
  onDisarm,
  onChange,
  onMove,
  onDuplicate,
  onDelete,
}: {
  q: ReviewQuestion;
  index: number;
  count: number;
  onArm: () => void;
  onDisarm: () => void;
  onChange: (q: ReviewQuestion) => void;
  onMove: (dir: -1 | 1) => void;
  onDuplicate: () => void;
  onDelete: () => void;
}) {
  const set = (patch: Partial<ReviewQuestion>) => onChange({ ...q, ...patch });

  const changeType = (type: ReviewQuestionType) => {
    const fresh = newQuestion(type);
    onChange({
      id: q.id,
      text: q.text,
      description: q.description,
      required: q.required,
      allowComment: q.allowComment,
      commentRequired: q.commentRequired,
      type,
      // keep existing options/labels when switching between compatible types
      options:
        type === "single_choice" || type === "multiple_choice"
          ? (q.options?.length ? q.options : fresh.options)
          : undefined,
      labels: type === "likert" ? (q.labels?.length ? q.labels : fresh.labels) : undefined,
      min: type === "rating" ? (q.min ?? 1) : undefined,
      max: type === "rating" ? (q.max ?? 5) : undefined,
      minLabel: type === "rating" ? q.minLabel : undefined,
      maxLabel: type === "rating" ? q.maxLabel : undefined,
    });
  };

  const options = q.options ?? [];
  const labels = q.labels ?? [];
  const min = q.min ?? 1;
  const max = q.max ?? 5;

  return (
    <div className="space-y-2 rounded-lg border border-gray-200 bg-white p-3">
      <div className="flex flex-wrap items-start gap-2">
        <span className="mt-1">
          <DragHandle title="Drag to move this question (also into another section)" onArm={onArm} onDisarm={onDisarm} />
        </span>
        <span className="mt-1.5 text-xs font-semibold text-gray-400">Q{index + 1}</span>
        <input
          value={q.text}
          onChange={(e) => set({ text: e.target.value })}
          placeholder="Question"
          className={`${input} min-w-[200px] flex-1 font-medium`}
        />
        <select
          value={q.type}
          onChange={(e) => changeType(e.target.value as ReviewQuestionType)}
          className="rounded-lg border border-gray-300 px-2 py-1.5 text-sm"
        >
          {(Object.keys(QUESTION_TYPE_LABEL) as ReviewQuestionType[]).map((t) => (
            <option key={t} value={t}>
              {QUESTION_TYPE_LABEL[t]}
            </option>
          ))}
        </select>
      </div>
      <input
        value={q.description ?? ""}
        onChange={(e) => set({ description: e.target.value })}
        placeholder="Description or guidance (optional)"
        className={`${input} text-xs`}
      />

      {/* Type-specific settings */}
      {(q.type === "single_choice" || q.type === "multiple_choice") && (
        <div className="space-y-1.5 pl-6">
          {options.map((o, i) => (
            <div key={i} className="flex items-center gap-2">
              <span
                className={`h-3.5 w-3.5 shrink-0 border border-gray-400 ${
                  q.type === "single_choice" ? "rounded-full" : "rounded-sm"
                }`}
              />
              <input
                value={o}
                onChange={(e) => set({ options: options.map((x, k) => (k === i ? e.target.value : x)) })}
                placeholder={`Option ${i + 1}`}
                className="flex-1 border-b border-gray-200 px-1 py-0.5 text-sm focus:border-blue-500 focus:outline-none"
              />
              {options.length > 2 && (
                <button
                  type="button"
                  onClick={() => set({ options: options.filter((_, k) => k !== i) })}
                  className="text-gray-400 hover:text-red-600"
                  title="Remove option"
                >
                  <X size={14} />
                </button>
              )}
            </div>
          ))}
          <button
            type="button"
            onClick={() => set({ options: [...options, ""] })}
            className="text-xs font-medium text-blue-700 hover:underline"
          >
            + Add option
          </button>
        </div>
      )}

      {q.type === "likert" && (
        <div className="space-y-1.5 pl-6">
          <p className="text-[11px] text-gray-500">Scale labels, lowest to highest:</p>
          {labels.map((l, i) => (
            <div key={i} className="flex items-center gap-2">
              <span className="w-4 text-right text-xs text-gray-400">{i + 1}</span>
              <input
                value={l}
                onChange={(e) => set({ labels: labels.map((x, k) => (k === i ? e.target.value : x)) })}
                className="flex-1 border-b border-gray-200 px-1 py-0.5 text-sm focus:border-blue-500 focus:outline-none"
              />
              {labels.length > 2 && (
                <button
                  type="button"
                  onClick={() => set({ labels: labels.filter((_, k) => k !== i) })}
                  className="text-gray-400 hover:text-red-600"
                  title="Remove point"
                >
                  <X size={14} />
                </button>
              )}
            </div>
          ))}
          {labels.length < 10 && (
            <button
              type="button"
              onClick={() => set({ labels: [...labels, ""] })}
              className="text-xs font-medium text-blue-700 hover:underline"
            >
              + Add point
            </button>
          )}
        </div>
      )}

      {q.type === "rating" && (
        <div className="space-y-2 pl-6 text-xs text-gray-600">
          <div className="flex flex-wrap items-center gap-2">
            From
            <input
              type="number"
              inputMode="numeric"
              value={Number.isFinite(q.min) ? q.min : ""}
              onChange={(e) => set({ min: e.target.value === "" ? NaN : Math.round(Number(e.target.value)) })}
              className="w-16 rounded border border-gray-300 px-1.5 py-0.5 text-xs"
            />
            to
            <input
              type="number"
              inputMode="numeric"
              value={Number.isFinite(q.max) ? q.max : ""}
              onChange={(e) => set({ max: e.target.value === "" ? NaN : Math.round(Number(e.target.value)) })}
              className="w-16 rounded border border-gray-300 px-1.5 py-0.5 text-xs"
            />
            {Number.isFinite(min) && Number.isFinite(max) && max <= min && (
              <span className="text-red-600">The end has to be higher than the start</span>
            )}
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="flex items-center gap-2">
              <span className="w-8 text-right text-gray-400">{Number.isFinite(min) ? min : "–"}</span>
              <input
                value={q.minLabel ?? ""}
                onChange={(e) => set({ minLabel: e.target.value })}
                placeholder="Label (optional), e.g. Poor"
                className="flex-1 border-b border-gray-200 px-1 py-0.5 text-sm focus:border-blue-500 focus:outline-none"
              />
            </label>
            <label className="flex items-center gap-2">
              <span className="w-8 text-right text-gray-400">{Number.isFinite(max) ? max : "–"}</span>
              <input
                value={q.maxLabel ?? ""}
                onChange={(e) => set({ maxLabel: e.target.value })}
                placeholder="Label (optional), e.g. Excellent"
                className="flex-1 border-b border-gray-200 px-1 py-0.5 text-sm focus:border-blue-500 focus:outline-none"
              />
            </label>
          </div>
        </div>
      )}

      {(q.type === "short_text" || q.type === "long_text") && (
        <p className="pl-6 text-xs italic text-gray-400">
          {q.type === "short_text" ? "Short answer text" : "Long answer text"}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-3 border-t border-gray-100 pt-2 text-xs">
        <label className="inline-flex items-center gap-1.5 text-gray-700">
          <input
            type="checkbox"
            checked={q.required}
            onChange={(e) => set({ required: e.target.checked })}
            className="h-3.5 w-3.5 rounded border-gray-300 text-blue-600"
          />
          Required
        </label>
        {q.type !== "short_text" && q.type !== "long_text" && (
          <label className="inline-flex items-center gap-1.5 text-gray-700">
            <input
              type="checkbox"
              checked={!!q.allowComment}
              onChange={(e) =>
                set({ allowComment: e.target.checked, commentRequired: e.target.checked ? q.commentRequired : false })
              }
              className="h-3.5 w-3.5 rounded border-gray-300 text-blue-600"
            />
            Allow comment
          </label>
        )}
        {q.allowComment && q.type !== "short_text" && q.type !== "long_text" && (
          <div className="inline-flex rounded-md border border-gray-300 p-0.5">
            {[
              { v: false, label: "Comment optional" },
              { v: true, label: "Comment required" },
            ].map((o) => (
              <button
                key={o.label}
                type="button"
                onClick={() => set({ commentRequired: o.v })}
                className={`rounded px-2 py-0.5 font-medium ${
                  !!q.commentRequired === o.v ? "bg-gray-900 text-white" : "text-gray-600 hover:bg-gray-100"
                }`}
              >
                {o.label}
              </button>
            ))}
          </div>
        )}
        {isScored(q) && <span className="text-gray-400">Counts toward the score</span>}
        <div className="ml-auto flex items-center gap-1 text-gray-400">
          <IconBtn title="Move up" onClick={() => onMove(-1)} disabled={index === 0}>
            <ArrowUp size={13} />
          </IconBtn>
          <IconBtn title="Move down" onClick={() => onMove(1)} disabled={index === count - 1}>
            <ArrowDown size={13} />
          </IconBtn>
          <IconBtn title="Duplicate question" onClick={onDuplicate}>
            <Copy size={13} />
          </IconBtn>
          <IconBtn title="Delete question" onClick={onDelete} disabled={count === 1} danger>
            <Trash2 size={13} />
          </IconBtn>
        </div>
      </div>
    </div>
  );
}

function IconBtn({
  title,
  onClick,
  disabled,
  danger,
  children,
}: {
  title: string;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      disabled={disabled}
      className={`rounded p-1 hover:bg-gray-100 disabled:opacity-30 disabled:hover:bg-transparent ${
        danger ? "hover:text-red-600" : "hover:text-gray-700"
      }`}
    >
      {children}
    </button>
  );
}
