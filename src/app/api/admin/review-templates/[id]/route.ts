import { NextResponse } from "next/server";
import { validateSections } from "@/lib/performance/template";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { canManagePerformance } from "@/lib/utils";

async function requireAdmin() {
  const supabase = await createClient();
  const {
    data: { user: authUser },
  } = await supabase.auth.getUser();
  if (!authUser) return { error: "Unauthorized", status: 401 } as const;
  const { data: caller } = await supabase
    .from("users")
    .select("role")
    .eq("id", authUser.id)
    .single();
  if (!caller || !canManagePerformance(caller.role)) {
    return { error: "Forbidden", status: 403 } as const;
  }
  return { authUser, caller } as const;
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdmin();
  if ("error" in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  const { id } = await params;
  const body = await request.json().catch(() => ({}));
  const admin = createAdminClient();

  // A template that an open or closed cycle uses is frozen: changing its
  // questions would orphan answers already written. Duplicate it instead.
  const { data: inUse } = await admin
    .from("review_cycles")
    .select("name")
    .eq("template_id", id)
    .neq("status", "draft")
    .limit(1);
  if (inUse && inUse.length > 0) {
    return NextResponse.json(
      {
        error: `"${inUse[0].name}" is already using this template, so it can't change. Duplicate it to make a new version.`,
      },
      { status: 409 }
    );
  }

  const patch: Record<string, unknown> = {};
  if (body.name !== undefined) {
    if (!String(body.name).trim()) {
      return NextResponse.json({ error: "Give the template a name" }, { status: 400 });
    }
    patch.name = String(body.name).trim();
  }
  if (body.description !== undefined) patch.description = body.description?.trim() || null;
  if (body.sections !== undefined) {
    const checked = validateSections(body.sections);
    if ("error" in checked) return NextResponse.json({ error: checked.error }, { status: 400 });
    patch.sections = checked.sections;
  }
  patch.updated_at = new Date().toISOString();

  const { error } = await admin
    .from("review_form_templates")
    .update(patch)
    .eq("id", id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdmin();
  if ("error" in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  const { id } = await params;
  const admin = createAdminClient();
  const { error } = await admin
    .from("review_form_templates")
    .delete()
    .eq("id", id);
  if (error) {
    // FK from review_cycles.template_id is ON DELETE RESTRICT.
    const used = error.code === "23503";
    return NextResponse.json(
      { error: used ? "A cycle uses this template, so it can't be deleted" : error.message },
      { status: used ? 409 : 500 }
    );
  }
  return NextResponse.json({ ok: true });
}
