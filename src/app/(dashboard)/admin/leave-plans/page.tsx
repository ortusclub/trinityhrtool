import { redirect } from "next/navigation";

// Leave plans now live on the combined Leave Settings page.
export default function LeavePlansPage() {
  redirect("/admin/leave?tab=plans");
}
