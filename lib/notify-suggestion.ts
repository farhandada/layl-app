import nodemailer from "nodemailer";
import type { SuggestionCategory } from "@/lib/suggestions";

/**
 * Emails a new suggestion the moment it's saved, so checking the box doesn't
 * depend on remembering to run `pnpm suggestions:export`.
 *
 * Best-effort only. The suggestion is already in Postgres by the time this is
 * called — `pnpm suggestions:export` is still the source of truth — so a
 * failure here (bad credentials, Gmail down, no network) must never surface
 * to the person who just submitted a note. Log it and move on.
 *
 * Gmail SMTP rather than a transactional email API: free with an app
 * password, no account/quota to run up, in keeping with the "nothing may
 * cost money" rule in CLAUDE.md.
 */
export async function notifySuggestion(suggestion: {
  id: string;
  category: SuggestionCategory;
  message: string;
  email: string | null;
}) {
  const user = process.env.GMAIL_USER;
  const pass = process.env.GMAIL_APP_PASSWORD;
  const to = process.env.SUGGESTION_NOTIFY_EMAIL;

  if (!user || !pass || !to) return;

  try {
    const transport = nodemailer.createTransport({
      service: "gmail",
      auth: { user, pass },
    });

    await transport.sendMail({
      from: user,
      to,
      subject: `[Suggestion] ${suggestion.category}`,
      text: [
        suggestion.message,
        "",
        suggestion.email ? `reply to: ${suggestion.email}` : null,
        `id: ${suggestion.id}`,
      ]
        .filter((line) => line !== null)
        .join("\n"),
    });
  } catch (err) {
    console.error("notifySuggestion failed:", err);
  }
}
