import { Resend } from "resend";

let resendClient: Resend | null = null;

export function getResendClient(): Resend {
  if (!resendClient) {
    resendClient = new Resend(process.env.RESEND_API_KEY);
  }
  return resendClient;
}

export async function sendEmail({
  to,
  cc,
  subject,
  html,
}: {
  to: string | string[];
  cc?: string | string[];
  subject: string;
  html: string;
}): Promise<{ success: boolean; messageId?: string; error?: string }> {
  const resend = getResendClient();
  const ccList = cc ? (Array.isArray(cc) ? cc : [cc]) : undefined;
  const toList = Array.isArray(to) ? to : [to];

  // Retry brief failures (rate limits, Resend 5xx, network) with backoff.
  // Quota and validation errors won't clear by retrying, so they fail fast.
  const waits = [1000, 3000];
  let lastError = "Unknown error";
  for (let attempt = 0; attempt <= waits.length; attempt++) {
    try {
      const { data, error } = await resend.emails.send({
        from: "Trinity HR <hr@ortusclub.com>",
        to: toList,
        ...(ccList && ccList.length > 0 ? { cc: ccList } : {}),
        subject,
        html,
      });
      if (!error) return { success: true, messageId: data?.id };
      lastError = `${error.name}: ${error.message}`;
      const code = error.statusCode;
      const transient =
        code === null || code >= 500 || (code === 429 && error.name === "rate_limit_exceeded");
      if (!transient) break;
    } catch (err) {
      lastError = err instanceof Error ? err.message : "Unknown error";
    }
    if (attempt < waits.length) await new Promise((r) => setTimeout(r, waits[attempt]));
  }

  // Surfaces in Vercel runtime logs, so lost emails are visible.
  console.error(`[email] failed "${subject}" to ${toList.join(", ")}: ${lastError}`);
  return { success: false, error: lastError };
}
