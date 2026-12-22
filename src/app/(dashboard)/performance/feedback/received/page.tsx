import { redirect } from "next/navigation";

// "View feedback" is now a mode on the main Peer Feedback page.
export default function FeedbackReceivedPage() {
  redirect("/performance/feedback?view=received");
}
