import { redirect } from "next/navigation";

// Leave credits now live on the combined Leave Settings page.
export default function LeaveCreditsPage() {
  redirect("/admin/leave?tab=credits");
}
