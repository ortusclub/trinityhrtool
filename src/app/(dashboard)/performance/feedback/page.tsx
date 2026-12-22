import Link from "next/link";
import {
  Send,
  Inbox,
  PenLine,
  ShieldCheck,
  UserCheck,
  MessageCircle,
  EyeOff,
  Info,
  ChevronDown,
} from "lucide-react";
import { getCurrentUser } from "@/lib/auth/helpers";
import { createAdminClient } from "@/lib/supabase/admin";
import { cn, displayName, formatDate } from "@/lib/utils";
import type { P2PFeedbackStatus } from "@/types/database";
import {
  FeedbackForm,
  type FeedbackCandidate,
} from "@/components/performance/feedback-form";
import {
  ReceivedFeedbackList,
  type ReceivedFeedbackItem,
} from "@/components/performance/received-feedback-list";

type Mode = "send" | "received";

// Statuses as the AUTHOR should read them (HR sees new/forwarded/dismissed).
const authorStatus: Record<P2PFeedbackStatus, { label: string; style: string }> = {
  new: { label: "With HR", style: "bg-blue-100 text-blue-700" },
  forwarded: { label: "Passed on", style: "bg-green-100 text-green-700" },
  dismissed: { label: "Closed by HR", style: "bg-gray-200 text-gray-700" },
};

const userCols = "full_name, preferred_name, first_name, last_name, email";

export default async function PerformanceFeedbackPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string }>;
}) {
  const { view } = await searchParams;
  const mode: Mode = view === "received" ? "received" : "send";
  const user = await getCurrentUser();
  const admin = createAdminClient();

  // Needed for both modes: the count drives the badge on the selector.
  const { count: receivedCount } = await admin
    .from("p2p_feedback")
    .select("id", { count: "exact", head: true })
    .contains("recipient_user_ids", [user.id])
    .eq("status", "forwarded");

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-[20px] text-gray-900 dark:text-gray-100">
          Peer Feedback
        </h2>
        <p className="text-sm text-gray-600 dark:text-gray-400">
          Anonymous feedback between colleagues, reviewed by HR before anyone
          else sees it.
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <ModeCard
          href="/performance/feedback"
          active={mode === "send"}
          icon={<Send size={18} />}
          title="Send feedback"
          description="Share feedback about a colleague or a team. Only HR sees that it came from you."
        />
        <ModeCard
          href="/performance/feedback?view=received"
          active={mode === "received"}
          icon={<Inbox size={18} />}
          title="View feedback"
          description="Feedback HR has passed to you to share with your team. The author stays anonymous."
          count={receivedCount ?? 0}
        />
      </div>

      {/* Selected mode's content sits in a shaded panel so it reads as
          belonging to the card chosen above (same pattern as Manage). */}
      <div className="rounded-2xl border border-gray-200 bg-gray-50/70 p-4 dark:border-gray-700 dark:bg-gray-900/40">
        {mode === "send" ? (
          <SendView userId={user.id} admin={admin} />
        ) : (
          <ReceivedView userId={user.id} admin={admin} />
        )}
      </div>
    </div>
  );
}

function ModeCard({
  href,
  active,
  icon,
  title,
  description,
  count,
}: {
  href: string;
  active: boolean;
  icon: React.ReactNode;
  title: string;
  description: string;
  count?: number;
}) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "group flex gap-3 rounded-xl border p-4 transition-colors",
        active
          ? "border-blue-600 bg-blue-50/60 ring-1 ring-blue-600 dark:border-blue-400 dark:bg-blue-950/30 dark:ring-blue-400"
          : "border-gray-200 bg-white hover:border-gray-300 hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-800 dark:hover:bg-gray-700/60"
      )}
    >
      <span
        className={cn(
          "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg",
          active
            ? "bg-blue-600 text-white"
            : "bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-300"
        )}
      >
        {icon}
      </span>
      <span className="min-w-0">
        <span className="flex items-center gap-2 text-sm font-semibold text-gray-900 dark:text-gray-100">
          {title}
          {!!count && (
            <span className="rounded-full bg-red-500 px-1.5 text-[10px] font-semibold text-white">
              {count}
            </span>
          )}
        </span>
        <span className="mt-0.5 block text-xs text-gray-600 dark:text-gray-400">
          {description}
        </span>
      </span>
    </Link>
  );
}

/**
 * Collapsible "Information" panel. Closed by default so the mode cards stay
 * the focus; opens to a few short points about the selected mode. Native <details>, so
 * it needs no client JS.
 */
function InfoPanel({
  label,
  steps,
}: {
  label: string;
  steps: { icon: React.ReactNode; title: string; text: string }[];
}) {
  return (
    <details className="group">
      {/* Styled as a small button so it reads as clickable. */}
      <summary className="inline-flex cursor-pointer list-none items-center gap-1.5 rounded-full border border-blue-200 bg-blue-50 px-3 py-1 text-xs font-medium text-blue-700 select-none transition-colors hover:border-blue-300 hover:bg-blue-100 dark:border-blue-900 dark:bg-blue-950/40 dark:text-blue-300 dark:hover:bg-blue-950/70 [&::-webkit-details-marker]:hidden">
        <Info size={13} />
        {label}
        <ChevronDown
          size={13}
          className="transition-transform group-open:rotate-180"
        />
      </summary>
      <ol
        className={cn(
          "mt-2 grid gap-4 rounded-xl border border-gray-200 bg-white px-4 py-4 sm:grid-cols-2 dark:border-gray-700 dark:bg-gray-800",
          steps.length >= 4 ? "lg:grid-cols-4" : "lg:grid-cols-3"
        )}
      >
        {steps.map((s) => (
          <li key={s.title} className="flex gap-3">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-blue-50 text-blue-600 dark:bg-blue-950/40 dark:text-blue-400">
              {s.icon}
            </span>
            <span>
              <span className="block text-sm font-medium text-gray-900 dark:text-gray-100">
                {s.title}
              </span>
              <span className="block text-xs text-gray-600 dark:text-gray-400">
                {s.text}
              </span>
            </span>
          </li>
        ))}
      </ol>
    </details>
  );
}

async function SendView({
  userId,
  admin,
}: {
  userId: string;
  admin: ReturnType<typeof createAdminClient>;
}) {
  const [{ data: usersData }, { data: mine }] = await Promise.all([
    admin
      .from("users")
      .select(
        "id, full_name, preferred_name, first_name, last_name, email, department"
      )
      .eq("is_active", true)
      .order("full_name"),
    admin
      .from("p2p_feedback")
      .select(
        `id, target_department, subject, status, created_at, target:users!p2p_feedback_target_user_id_fkey(${userCols})`
      )
      .eq("author_id", userId)
      .order("created_at", { ascending: false }),
  ]);

  const candidates: FeedbackCandidate[] = (usersData ?? []).map((u) => ({
    id: u.id,
    full_name: u.full_name,
    preferred_name: u.preferred_name,
    first_name: u.first_name,
    last_name: u.last_name,
    email: u.email,
    department: u.department,
  }));
  const departments = Array.from(
    new Set(candidates.map((c) => c.department).filter(Boolean))
  ).sort() as string[];

  return (
    <div className="space-y-6">
      <InfoPanel
        label="Information"
        steps={[
          {
            icon: <PenLine size={14} />,
            title: "Write feedback",
            text: "Pick a department and write about them, or about someone in it.",
          },
          {
            icon: <ShieldCheck size={14} />,
            title: "HR reviews it",
            text: "HR checks it, then sends it on.",
          },
          {
            icon: <UserCheck size={14} />,
            title: "Manager shares it",
            text: "The right manager passes it on to the person or department.",
          },
          {
            icon: <EyeOff size={14} />,
            title: "Feedback is anonymous",
            text: "Only HR can see who wrote it.",
          },
        ]}
      />

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <section className="space-y-2">
          <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-100">
            New feedback
          </h3>
          <FeedbackForm
            currentUserId={userId}
            departments={departments}
            candidates={candidates}
          />
        </section>

        <section className="space-y-2">
          <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-100">
            Your submissions
          </h3>
          <div className="rounded-xl border border-gray-200 bg-white shadow-sm dark:border-gray-700 dark:bg-gray-800">
            {!mine || mine.length === 0 ? (
              <p className="p-6 text-center text-sm text-gray-500">
                You haven&apos;t sent any feedback yet. Anything you send shows
                up here so you can see where it is.
              </p>
            ) : (
              <ul className="divide-y divide-gray-100 dark:divide-gray-700">
                {mine.map((f) => {
                  const target = Array.isArray(f.target) ? f.target[0] : f.target;
                  const s = authorStatus[f.status as P2PFeedbackStatus];
                  return (
                    <li
                      key={f.id}
                      className="flex items-center justify-between gap-4 px-4 py-3"
                    >
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <p className="truncate text-sm font-medium text-gray-900 dark:text-gray-100">
                          {f.subject}
                        </p>
                        <p className="truncate text-xs text-gray-500">
                          {f.target_department}
                          {target ? ` · ${displayName(target)}` : ""} ·{" "}
                          {formatDate(f.created_at)}
                        </p>
                      </div>
                      <span
                        className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${
                          s?.style ?? "bg-gray-100"
                        }`}
                      >
                        {s?.label ?? f.status}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}

async function ReceivedView({
  userId,
  admin,
}: {
  userId: string;
  admin: ReturnType<typeof createAdminClient>;
}) {
  // Only fields the recipient is allowed to see — never the author.
  const { data: rows } = await admin
    .from("p2p_feedback")
    .select(
      `id, target_department, target_user_id, subject, message, hr_notes, reviewed_at,
       target:users!p2p_feedback_target_user_id_fkey(${userCols})`
    )
    .contains("recipient_user_ids", [userId])
    .eq("status", "forwarded")
    .order("reviewed_at", { ascending: false });

  const items: ReceivedFeedbackItem[] = (rows ?? []).map((f) => {
    const target = Array.isArray(f.target) ? f.target[0] : f.target;
    return {
      id: f.id,
      department: f.target_department,
      targetName: target ? displayName(target) : null,
      subject: f.subject,
      message: f.message,
      hrNotes: f.hr_notes,
      forwardedAt: f.reviewed_at,
    };
  });

  return (
    <div className="space-y-6">
      <InfoPanel
        label="Information"
        steps={[
          {
            icon: <ShieldCheck size={14} />,
            title: "Sent by HR",
            text: "Feedback about your team or someone you manage lands here.",
          },
          {
            icon: <EyeOff size={14} />,
            title: "Feedback is anonymous",
            text: "You won't be able to see who wrote it.",
          },
          {
            icon: <MessageCircle size={14} />,
            title: "Share it with them",
            text: "Talk it through with the person or team in your next check-in.",
          },
        ]}
      />

      {items.length === 0 ? (
        <div className="rounded-xl border border-dashed border-gray-300 bg-white p-8 text-center dark:border-gray-600 dark:bg-gray-800">
          <Inbox size={22} className="mx-auto mb-2 text-gray-400" />
          <p className="text-sm font-medium text-gray-900 dark:text-gray-100">
            Nothing to pass on right now
          </p>
          <p className="mt-1 text-xs text-gray-500">
            When HR forwards feedback about your team or someone who reports to
            you, it&apos;ll appear here.
          </p>
        </div>
      ) : (
        <ReceivedFeedbackList items={items} />
      )}
    </div>
  );
}
