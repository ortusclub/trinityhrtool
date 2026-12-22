import { NextResponse } from "next/server";
import { notifyTasksAssigned } from "@/lib/performance/notify";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { canManagePerformance } from "@/lib/utils";

/**
 * Add or remove people on an existing cycle (draft or open; not closed).
 *   POST   { employee_ids: string[] }  each gets a review, with their direct
 *                                      manager as primary reviewer (same as
 *                                      at creation)
 *   DELETE ?employee_id=…              deletes their review and everything
 *                                      written on it
 */
async function requireManager() {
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
  return { authUser } as const;
}

async function loadCycle(admin: ReturnType<typeof createAdminClient>, id: string) {
  const { data: cycle } = await admin
    .from("review_cycles")
    .select("id, status")
    .eq("id", id)
    .single();
  if (!cycle) return { error: "Cycle not found", status: 404 } as const;
  if (cycle.status === "closed") {
    return { error: "Reopen the cycle to change who's in it", status: 409 } as const;
  }
  return { cycle } as const;
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireManager();
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { id } = await params;
  const admin = createAdminClient();
  const loaded = await loadCycle(admin, id);
  if ("error" in loaded) return NextResponse.json({ error: loaded.error }, { status: loaded.status });

  const body = (await request.json().catch(() => ({}))) as { employee_ids?: string[] };
  const requested = Array.from(new Set(body.employee_ids ?? []));
  if (requested.length === 0) {
    return NextResponse.json({ error: "Pick at least one person" }, { status: 400 });
  }

  // Skip anyone already in the cycle.
  const { data: existing } = await admin
    .from("reviews")
    .select("employee_id")
    .eq("cycle_id", id)
    .in("employee_id", requested);
  const already = new Set((existing ?? []).map((r) => r.employee_id));
  const toAdd = requested.filter((e) => !already.has(e));
  if (toAdd.length === 0) return NextResponse.json({ ok: true, added: 0 });

  await admin
    .from("review_cycle_participants")
    .insert(toAdd.map((employee_id) => ({ cycle_id: id, employee_id })));
  const { data: reviews, error } = await admin
    .from("reviews")
    .insert(toAdd.map((employee_id) => ({ cycle_id: id, employee_id })))
    .select("id, employee_id");
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const { data: people } = await admin
    .from("users")
    .select("id, manager_id")
    .in("id", toAdd);
  const managerOf = new Map((people ?? []).map((u) => [u.id, u.manager_id as string | null]));
  const reviewerRows = (reviews ?? [])
    .map((r) => ({ review_id: r.id, reviewer_id: managerOf.get(r.employee_id) ?? null }))
    .filter((r): r is { review_id: string; reviewer_id: string } => !!r.reviewer_id)
    .map((r) => ({ ...r, role: "primary" }));
  if (reviewerRows.length > 0) {
    await admin.from("review_reviewers").insert(reviewerRows);
  }
  if (loaded.cycle.status === "open") {
    await notifyTasksAssigned(admin, (reviews ?? []).map((r) => r.id));
  }
  return NextResponse.json({ ok: true, added: toAdd.length });
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireManager();
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { id } = await params;
  const admin = createAdminClient();
  const loaded = await loadCycle(admin, id);
  if ("error" in loaded) return NextResponse.json({ error: loaded.error }, { status: loaded.status });

  const employeeId = new URL(request.url).searchParams.get("employee_id");
  if (!employeeId) return NextResponse.json({ error: "employee_id is required" }, { status: 400 });

  // Deleting the review cascades to its reviewers, their answers, and any
  // extension requests.
  const { error } = await admin
    .from("reviews")
    .delete()
    .eq("cycle_id", id)
    .eq("employee_id", employeeId);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  await admin
    .from("review_cycle_participants")
    .delete()
    .eq("cycle_id", id)
    .eq("employee_id", employeeId);
  return NextResponse.json({ ok: true });
}
