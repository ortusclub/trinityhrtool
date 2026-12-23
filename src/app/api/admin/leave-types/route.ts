import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { hasRole } from "@/lib/utils";
import { LEAVE_TYPE_COLUMNS, syncLeaveTypes } from "@/lib/leave-types-registry";

/**
 * HR-managed leave types (leave_types table).
 * POST  { label, universal?, no_negative? }      → add a type (key from label)
 * PATCH { key, label?, universal?, no_negative?, active?, sort_order? }
 * Types are never deleted (requests and plans reference them): retire with
 * active=false instead.
 */

async function requireAdmin() {
  const supabase = await createClient();
  const {
    data: { user: authUser },
  } = await supabase.auth.getUser();
  if (!authUser) return { error: "Unauthorized", status: 401 } as const;
  const { data: caller } = await supabase.from("users").select("role").eq("id", authUser.id).single();
  if (!caller || !hasRole(caller.role, "hr_admin")) return { error: "Forbidden", status: 403 } as const;
  return { ok: true } as const;
}

function keyFromLabel(label: string): string {
  return label
    .toLowerCase()
    .replace(/\bleave\b/g, "")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .replace(/^(\d)/, "t_$1");
}

export async function POST(request: Request) {
  const auth = await requireAdmin();
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const body = await request.json().catch(() => ({}));
  const label = String(body.label ?? "").trim();
  if (!label) return NextResponse.json({ error: "Give the leave type a name" }, { status: 400 });
  const key = keyFromLabel(label);
  if (!key) return NextResponse.json({ error: "That name needs at least one letter" }, { status: 400 });

  const admin = createAdminClient();
  const { data: existing } = await admin.from("leave_types").select("key, label").eq("key", key).maybeSingle();
  if (existing) {
    return NextResponse.json({ error: `"${existing.label}" already exists` }, { status: 409 });
  }
  const { data: maxRow } = await admin
    .from("leave_types")
    .select("sort_order")
    .order("sort_order", { ascending: false })
    .limit(1)
    .maybeSingle();
  const { data, error } = await admin
    .from("leave_types")
    .insert({
      key,
      label,
      universal: body.universal === true,
      no_negative: body.no_negative === true,
      active: true,
      sort_order: (maxRow?.sort_order ?? 0) + 10,
    })
    .select(LEAVE_TYPE_COLUMNS)
    .single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  await syncLeaveTypes(admin, { force: true });
  return NextResponse.json({ type: data });
}

export async function PATCH(request: Request) {
  const auth = await requireAdmin();
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const body = await request.json().catch(() => ({}));
  const key = String(body.key ?? "");
  if (!key) return NextResponse.json({ error: "key is required" }, { status: 400 });
  const patch: Record<string, unknown> = {};
  if (typeof body.label === "string") {
    const label = body.label.trim();
    if (!label) return NextResponse.json({ error: "The name can't be empty" }, { status: 400 });
    patch.label = label;
  }
  for (const f of ["universal", "no_negative", "active"] as const) {
    if (typeof body[f] === "boolean") patch[f] = body[f];
  }
  if (typeof body.sort_order === "number") patch.sort_order = body.sort_order;
  if (Object.keys(patch).length === 0) return NextResponse.json({ error: "Nothing to change" }, { status: 400 });

  const admin = createAdminClient();
  const { data, error } = await admin
    .from("leave_types")
    .update(patch)
    .eq("key", key)
    .select(LEAVE_TYPE_COLUMNS)
    .single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  await syncLeaveTypes(admin, { force: true });
  return NextResponse.json({ type: data });
}

/**
 * DELETE { key } — only for a leave type nothing uses yet (no requests,
 * credits, plan allocations or activations). Anything in use must be retired
 * instead, so history and balances stay intact.
 */
export async function DELETE(request: Request) {
  const auth = await requireAdmin();
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const body = await request.json().catch(() => ({}));
  const key = String(body.key ?? "");
  if (!key) return NextResponse.json({ error: "key is required" }, { status: 400 });

  const admin = createAdminClient();
  const uses: string[] = [];
  for (const [table, what] of [
    ["leave_requests", "leave request"],
    ["leave_credits", "credit"],
    ["leave_plan_allocations", "plan"],
    ["employee_leave_types", "activation"],
  ] as const) {
    const { count, error } = await admin.from(table).select("*", { count: "exact", head: true }).eq("leave_type", key);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    if (count) uses.push(`${count} ${what}${count === 1 ? "" : "s"}`);
  }
  if (uses.length > 0) {
    return NextResponse.json(
      { error: `Can't delete: it's used by ${uses.join(", ")}. Retire it instead, or remove it from those first.` },
      { status: 409 }
    );
  }
  const { error } = await admin.from("leave_types").delete().eq("key", key);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  await syncLeaveTypes(admin, { force: true });
  return NextResponse.json({ ok: true });
}
