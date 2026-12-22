"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Copy, Eye, Lock, Pencil, Plus, Save, Trash2 } from "lucide-react";
import { TemplatePreview } from "@/components/admin/template-preview";
import type { ReviewFormTemplate, ReviewSection } from "@/types/database";
import { AUDIENCE_LABEL } from "@/lib/performance/template";
import { TemplateBuilder, newSection } from "@/components/admin/review-template-builder";

type Editing =
  | null
  | { mode: "create"; name: string; description: string; sections: ReviewSection[] }
  | { mode: "edit"; id: string; name: string; description: string; sections: ReviewSection[] };

/**
 * Template list + builder. A template used by an open/closed cycle is locked
 * (answers depend on its questions); duplicate it to make a new version.
 */
export function ReviewTemplatesManager({
  initialTemplates,
  lockedIds,
}: {
  initialTemplates: ReviewFormTemplate[];
  lockedIds: string[];
}) {
  const router = useRouter();
  const locked = new Set(lockedIds);
  const [editing, setEditing] = useState<Editing>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<null | { name: string; sections: ReviewSection[] }>(null);
  const previewModal = preview && (
    <TemplatePreview name={preview.name} sections={preview.sections} onClose={() => setPreview(null)} />
  );

  const startCreate = () => {
    setError(null);
    setEditing({ mode: "create", name: "", description: "", sections: [newSection()] });
  };
  const startEdit = (t: ReviewFormTemplate) => {
    setError(null);
    setEditing({
      mode: "edit",
      id: t.id,
      name: t.name,
      description: t.description ?? "",
      sections: structuredClone(t.sections ?? []),
    });
  };
  const startDuplicate = (t: ReviewFormTemplate) => {
    setError(null);
    setEditing({
      mode: "create",
      name: `${t.name} (copy)`,
      description: t.description ?? "",
      sections: (t.sections ?? []).map((s) => ({
        ...structuredClone(s),
        id: crypto.randomUUID(),
        questions: s.questions.map((q) => ({ ...structuredClone(q), id: crypto.randomUUID() })),
      })),
    });
  };

  const save = async () => {
    if (!editing) return;
    setBusy(true);
    setError(null);
    const body = JSON.stringify({
      name: editing.name,
      description: editing.description,
      sections: editing.sections,
    });
    const res =
      editing.mode === "create"
        ? await fetch("/api/admin/review-templates", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body,
          })
        : await fetch(`/api/admin/review-templates/${editing.id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body,
          });
    setBusy(false);
    if (!res.ok) {
      setError((await res.json().catch(() => ({}))).error ?? "Save failed");
      return;
    }
    setEditing(null);
    router.refresh();
  };

  const remove = async (t: ReviewFormTemplate) => {
    if (!confirm(`Delete the template "${t.name}"?`)) return;
    const res = await fetch(`/api/admin/review-templates/${t.id}`, { method: "DELETE" });
    if (!res.ok) {
      alert((await res.json().catch(() => ({}))).error ?? "Delete failed");
      return;
    }
    router.refresh();
  };

  if (editing) {
    return (
      <div className="space-y-4">
        <div className="space-y-3 rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
          <input
            value={editing.name}
            onChange={(e) => setEditing({ ...editing, name: e.target.value })}
            placeholder="Template name, e.g. Quarterly performance review"
            className="w-full border-b border-gray-200 px-1 pb-1 text-xl font-semibold focus:border-blue-500 focus:outline-none"
          />
          <textarea
            value={editing.description}
            onChange={(e) => setEditing({ ...editing, description: e.target.value })}
            placeholder="Description (optional): what this review is for"
            rows={2}
            className="w-full rounded-lg border border-gray-300 px-3 py-1.5 text-sm"
          />
        </div>

        <TemplateBuilder
          sections={editing.sections}
          onChange={(sections) => setEditing({ ...editing, sections })}
        />

        {error && (
          <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>
        )}
        <div className="flex flex-wrap gap-2 pt-1">
          <button
            type="button"
            onClick={save}
            disabled={busy}
            className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
          >
            <Save size={14} /> {busy ? "Saving…" : editing.mode === "create" ? "Create template" : "Save changes"}
          </button>
          <button
            type="button"
            onClick={() => setPreview({ name: editing.name, sections: editing.sections })}
            className="inline-flex items-center gap-1 rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
          >
            <Eye size={14} /> Preview
          </button>
          <button
            type="button"
            onClick={() => {
              if (confirm("Discard your changes?")) setEditing(null);
            }}
            className="rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
          >
            Cancel
          </button>
        </div>
        {previewModal}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex justify-end">
        <button
          type="button"
          onClick={startCreate}
          className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-700"
        >
          <Plus size={14} /> New template
        </button>
      </div>

      {initialTemplates.length === 0 ? (
        <div className="rounded-xl border border-dashed border-gray-300 bg-white p-8 text-center text-sm text-gray-500">
          No templates yet. Create one to start building review cycles.
        </div>
      ) : (
        <div className="space-y-2">
          {initialTemplates.map((t) => {
            const isLocked = locked.has(t.id);
            const sections = t.sections ?? [];
            const qCount = sections.reduce((n, s) => n + s.questions.length, 0);
            return (
              <div key={t.id} className="rounded-xl border border-gray-200 bg-white p-4">
                <div className="flex flex-wrap items-start gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-2 text-sm font-semibold text-gray-900">
                      {t.name}
                      {isLocked && (
                        <span
                          title="Used by an open or closed cycle, so it can't change. Duplicate it to edit."
                          className="inline-flex items-center gap-1 rounded-full bg-gray-100 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider text-gray-600"
                        >
                          <Lock size={10} /> In use
                        </span>
                      )}
                    </p>
                    {t.description && <p className="text-xs text-gray-500">{t.description}</p>}
                    <p className="mt-1 text-xs text-gray-500">
                      {sections.length} section{sections.length === 1 ? "" : "s"} · {qCount} question
                      {qCount === 1 ? "" : "s"}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {sections.map((s) => (
                        <span
                          key={s.id}
                          className="rounded-md bg-gray-50 px-2 py-0.5 text-[11px] text-gray-600 ring-1 ring-gray-200"
                        >
                          {s.title} · {AUDIENCE_LABEL[s.audience]}
                        </span>
                      ))}
                    </div>
                  </div>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => setPreview({ name: t.name, sections: t.sections ?? [] })}
                      className="inline-flex items-center gap-1 rounded-lg border border-gray-300 px-2.5 py-1 text-xs font-medium text-gray-700 hover:bg-gray-50"
                    >
                      <Eye size={12} /> Preview
                    </button>
                    {!isLocked && (
                      <button
                        type="button"
                        onClick={() => startEdit(t)}
                        className="inline-flex items-center gap-1 rounded-lg border border-gray-300 px-2.5 py-1 text-xs font-medium text-gray-700 hover:bg-gray-50"
                      >
                        <Pencil size={12} /> Edit
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => startDuplicate(t)}
                      className="inline-flex items-center gap-1 rounded-lg border border-gray-300 px-2.5 py-1 text-xs font-medium text-gray-700 hover:bg-gray-50"
                    >
                      <Copy size={12} /> Duplicate
                    </button>
                    {!isLocked && (
                      <button
                        type="button"
                        onClick={() => remove(t)}
                        className="inline-flex items-center gap-1 rounded-lg border border-gray-300 px-2.5 py-1 text-xs font-medium text-gray-500 hover:bg-red-50 hover:text-red-600"
                      >
                        <Trash2 size={12} />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
      {previewModal}
    </div>
  );
}
