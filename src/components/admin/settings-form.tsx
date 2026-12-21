"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useRouter } from "next/navigation";
import { Save } from "lucide-react";
import type { SystemSetting } from "@/types/database";

const SETTING_LABELS: Record<string, string> = {
  late_tolerance_minutes: "Late Arrival Tolerance (minutes)",
  early_tolerance_minutes: "Early Departure Tolerance (minutes)",
  shift_cutoff_hour: "Day Start Time (activity before this time is attributed to the previous day's overtime)",
  pre_shift_window_hours:
    "Pre-shift Window (hours) — activity within this many hours of a scheduled start counts as today's clock-in",
  attendance_source:
    "Attendance Source — which system fills in clock in, clock out, late, early and absent (and so flags, reports and payroll)",
  attendance_flag_emails_enabled: "Send Attendance Flag Emails",
  birthday_emails_enabled: "Send Birthday Greeting Emails",
  anniversary_emails_enabled: "Send Work Anniversary Emails",
};

const BOOLEAN_SETTINGS = new Set([
  "attendance_flag_emails_enabled",
  "birthday_emails_enabled",
  "anniversary_emails_enabled",
]);

/** Settings with a fixed list of choices. Rendered as a dropdown. */
const CHOICE_SETTINGS: Record<string, { value: string; label: string }[]> = {
  attendance_source: [
    { value: "desktime", label: "DeskTime" },
    { value: "tracker", label: "Ortus Tracker" },
  ],
};

/** Settings stored as an integer hour (0–23). Rendered as a time picker. */
const HOUR_OF_DAY_SETTINGS = new Set(["shift_cutoff_hour"]);

function formatHour(h: number): string {
  const ampm = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 || 12;
  return `${h12}:00 ${ampm}`;
}

export function SettingsForm({ settings }: { settings: SystemSetting[] }) {
  const router = useRouter();
  const [values, setValues] = useState<Record<string, string>>(
    Object.fromEntries(settings.map((s) => [s.key, s.value]))
  );
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");

  const handleSave = async () => {
    setSaving(true);
    setMessage("");
    const supabase = createClient();

    const {
      data: { user },
    } = await supabase.auth.getUser();

    for (const [key, value] of Object.entries(values)) {
      await supabase
        .from("system_settings")
        .upsert({
          key,
          value,
          updated_by: user?.id,
          updated_at: new Date().toISOString(),
        });
    }

    setMessage("Settings saved successfully.");
    setSaving(false);
    router.refresh();
  };

  return (
    <div className="mx-auto max-w-2xl space-y-6 rounded-xl border border-gray-200 bg-white p-6">
      {message && (
        <div className="rounded-lg bg-green-50 p-3 text-sm text-green-700">
          {message}
        </div>
      )}

      {Object.entries(values).map(([key, value]) => (
        <div key={key}>
          <label className="block text-sm font-medium text-gray-700">
            {SETTING_LABELS[key] ?? key}
          </label>
          {BOOLEAN_SETTINGS.has(key) ? (
            <button
              type="button"
              onClick={() =>
                setValues({
                  ...values,
                  [key]: value === "true" ? "false" : "true",
                })
              }
              className={`mt-1 relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 ${
                value === "true" ? "bg-blue-600" : "bg-gray-200"
              }`}
            >
              <span
                className={`pointer-events-none inline-block h-5 w-5 rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                  value === "true" ? "translate-x-5" : "translate-x-0"
                }`}
              />
            </button>
          ) : CHOICE_SETTINGS[key] ? (
            <select
              value={value}
              onChange={(e) =>
                setValues({ ...values, [key]: e.target.value })
              }
              className="mt-1 block w-full rounded-lg border border-gray-300 px-3 py-2 shadow-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
            >
              {CHOICE_SETTINGS[key].map((choice) => (
                <option key={choice.value} value={choice.value}>
                  {choice.label}
                </option>
              ))}
            </select>
          ) : HOUR_OF_DAY_SETTINGS.has(key) ? (
            <select
              value={value}
              onChange={(e) =>
                setValues({ ...values, [key]: e.target.value })
              }
              className="mt-1 block w-full rounded-lg border border-gray-300 px-3 py-2 shadow-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
            >
              {Array.from({ length: 24 }, (_, h) => (
                <option key={h} value={h}>
                  {formatHour(h)}
                </option>
              ))}
            </select>
          ) : (
            <input
              type="text"
              value={value}
              onChange={(e) =>
                setValues({ ...values, [key]: e.target.value })
              }
              className="mt-1 block w-full rounded-lg border border-gray-300 px-3 py-2 shadow-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
            />
          )}
          <p className="mt-1 text-xs text-gray-500">Key: {key}</p>
        </div>
      ))}

      <button
        onClick={handleSave}
        disabled={saving}
        className="flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
      >
        <Save size={16} />
        {saving ? "Saving..." : "Save Settings"}
      </button>
    </div>
  );
}
