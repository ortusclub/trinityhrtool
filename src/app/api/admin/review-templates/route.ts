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

export async function POST(request: Request) {
  const auth = await requireAdmin();
  if ("error" in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  const body = await request.json().catch(() => ({}));
  const { name, description } = body;
  if (!name?.trim()) {
    return NextResponse.json({ error: "Give the template a name" }, { status: 400 });
  }
  const checked = validateSections(body.sections);
  if ("error" in checked) return NextResponse.json({ error: checked.error }, { status: 400 });
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("review_form_templates")
    .insert({
      name: name.trim(),
      description: description?.trim() || null,
      sections: checked.sections,
      created_by: auth.authUser.id,
    })
    .select("*")
    .single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true, template: data });
}
