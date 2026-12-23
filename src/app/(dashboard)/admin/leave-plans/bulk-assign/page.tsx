import { redirect } from "next/navigation";

// Bulk assign + scheduled plan changes now live on the Leave Settings page.
export default function BulkAssignPage() {
  redirect("/admin/leave?tab=assign");
}
