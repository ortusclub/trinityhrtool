"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";

export function SyncTrackerButton({ date }: { date: string }) {
  const router = useRouter();
  const [syncing, setSyncing] = useState(false);
  const [message, setMessage] = useState("");

  const handleSync = async () => {
    setSyncing(true);
    setMessage("");
    try {
      const res = await fetch("/api/admin/sync-tracker", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ date }),
      });
      const result = await res.json();
      if (!res.ok || result.error) {
        setMessage(result.error || "Sync failed");
      } else {
        const missing = result.unmatchedEmails?.length
          ? ` ${result.unmatchedEmails.length} tracker email(s) did not match an HR user.`
          : "";
        setMessage(`Saved ${result.saved} people from the tracker.${missing}`);
        router.refresh();
      }
    } catch {
      setMessage("Sync failed");
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div className="flex items-center gap-3">
      <button
        onClick={handleSync}
        disabled={syncing}
        className="inline-flex items-center gap-2 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-800 hover:bg-gray-50 disabled:opacity-60"
      >
        <RefreshCw size={16} className={syncing ? "animate-spin" : ""} />
        {syncing ? "Syncing..." : "Refresh tracker data"}
      </button>
      {message && <span className="text-sm text-gray-600">{message}</span>}
    </div>
  );
}
