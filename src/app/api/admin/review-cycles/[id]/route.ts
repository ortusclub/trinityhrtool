import { NextResponse } from "next/server";
import { notifyCycleOpened, notifyResults } from "@/lib/performance/notify";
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
  const { data: current } = await admin
    .from("review_cycles")
    .select("status, start_date, end_date")
    .eq("id", id)
    .single();
  if (!current) return NextResponse.json({ error: "Not found" }, { status: 404 });

  // What can change depends on where the cycle is (Brad, 2026-12-22):
  //   draft  → everything
  //   open   → name + due date (template/scope/open date are locked: answers
  //            and Monthly labels depend on them)
  //   closed → name only (reopen to change more)
  // `status` itself is always allowed (Open / Close / Reopen buttons).
  const editable: Record<string, string[]> = {
    draft: ["name", "template_id", "scope", "start_date", "end_date"],
    open: ["name", "end_date"],
    closed: ["name"],
  };
  const allowed = new Set([...(editable[current.status] ?? []), "status"]);
  const patch: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(body)) {
    if (v === undefined) continue;
    if (!allowed.has(k)) {
      return NextResponse.json(
        { error: `"${k}" can't be changed while the cycle is ${current.status}` },
        { status: 409 }
      );
    }
    patch[k] = v;
  }
  if (typeof patch.name === "string" && !patch.name.trim()) {
    return NextResponse.json({ error: "Name can't be empty" }, { status: 400 });
  }
  const start = (patch.start_date as string | undefined) ?? current.start_date;
  const end = (patch.end_date as string | undefined) ?? current.end_date;
  if (end < start) {
    return NextResponse.json({ error: "The due date can't be before the open date" }, { status: 400 });
  }
  // Closing releases every result not already visible: note who, to email them.
  const closing = current.status === "open" && patch.status === "closed";
  const newlyVisible: string[] = [];
  if (closing) {
    const { data: rs } = await admin
      .from("reviews")
      .select("id, status, released_at, self_submitted_at")
      .eq("cycle_id", id);
    for (const r of rs ?? []) {
      if (r.status !== "signed_off" && !(r.released_at && r.self_submitted_at)) newlyVisible.push(r.id);
    }
  }
  patch.updated_at = new Date().toISOString();
  const { error } = await admin
    .from("review_cycles")
    .update(patch)
    .eq("id", id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  if (current.status === "draft" && patch.status === "open") await notifyCycleOpened(admin, id);
  if (closing) await notifyResults(admin, newlyVisible.map((reviewId) => ({ reviewId, ready: false })));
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
  const { error } = await admin.from("review_cycles").delete().eq("id", id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
