"use client";

import { useState } from "react";
import { BellRing } from "lucide-react";

/** HR button: email everyone in the cycle who still has a review to submit. */
export function RemindNow({ cycleId, pending }: { cycleId: string; pending: number }) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  return (
    <span className="inline-flex items-center gap-2">
      <button
        type="button"
        disabled={busy || pending === 0}
        title={pending === 0 ? "Nobody has anything left to submit" : undefined}
        onClick={async () => {
          if (
            !confirm(
              `Email a reminder to the ${pending} ${pending === 1 ? "person" : "people"} who still have a review to submit?`
            )
          )
            return;
          setBusy(true);
          setNote(null);
          const res = await fetch(`/api/admin/review-cycles/${cycleId}/remind`, { method: "POST" });
          const data = await res.json().catch(() => ({}));
          setBusy(false);
          setNote(res.ok ? `Sent to ${data.sent} ${data.sent === 1 ? "person" : "people"}.` : (data.error ?? "Couldn't send"));
        }}
        className="inline-flex items-center gap-1 rounded-lg border border-gray-300 px-2.5 py-1 text-xs font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50"
      >
        <BellRing size={12} /> {busy ? "Sending…" : "Remind now"}
      </button>
      {note && <span className="text-xs text-gray-600">{note}</span>}
    </span>
  );
}
