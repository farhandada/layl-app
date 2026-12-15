/**
 * What a tester's note can be about: the three rows the Feedback sheet opens
 * on, and the label the owner reads beside each note.
 *
 * Pure and client-importable, like lib/suggestions.ts: the route that stores
 * these pulls in Prisma, and the sheet must offer exactly what the route
 * takes.
 *
 * Three, in the owner's own words for them (Nov 2026): "suggest a feature or
 * suggest a reciter", and something being broken, which is what a test round
 * is for. No "Other": a fourth row that means "none of these" is where every
 * note ends up, and the three cover anything a listener would say about a
 * listening app.
 */
// Problem first, what a test round is for; then an idea, then a reciter
// (the owner's pick 2 of mockups/feedback-flow, Dec 15 2026).
export const FEEDBACK_KINDS = ["problem", "feature", "reciter"] as const;
export type FeedbackKind = (typeof FEEDBACK_KINDS)[number];

export const FEEDBACK_LABELS: Record<FeedbackKind, string> = {
  // "Request", the owner's word for it when they asked for its own button
  // on Home (Nov 22 2026).
  reciter: "Request a reciter",
  feature: "Share an idea",
  problem: "Report a problem",
};

/**
 * What the field asks for, once a row is picked. The reciter's avoids the
 * word "name": iOS reads it in a field's label or placeholder and offers
 * "AutoFill Contact" over the keyboard (seen in the Simulator with "Their
 * name, and a link if you have one"; the playlist field had the same).
 */
export const FEEDBACK_PROMPTS: Record<FeedbackKind, string> = {
  reciter: "Who, and a link if you have one",
  feature: "What should Layl do?",
  problem: "What happened, and where",
};

/**
 * The one word each kind goes by on screen: the composer's tabs and the
 * owner's list. "Idea" for a feature, a listener's word for it (Dec 15 2026);
 * stored as "feature" still, so old notes and old builds keep their kind.
 */
export const FEEDBACK_WORDS: Record<FeedbackKind, string> = {
  problem: "Problem",
  feature: "Idea",
  reciter: "Reciter",
};

export function isFeedbackKind(value: unknown): value is FeedbackKind {
  return typeof value === "string" && (FEEDBACK_KINDS as readonly string[]).includes(value);
}

/**
 * Where a note stands, set by the owner (Settings → Feedback) and shown back
 * to the tester who sent it under Your feedback (the owner's picks 6 and 7 of
 * mockups/feedback-flow, Dec 15 2026: a note used to go in and nothing ever
 * came back). Null until the owner sets one; "Seen" before that is read off
 * when the owner first opened it, never stored as a status.
 */
export const FEEDBACK_STATUSES = ["looking", "done"] as const;
export type FeedbackStatus = (typeof FEEDBACK_STATUSES)[number];

export function isFeedbackStatus(value: unknown): value is FeedbackStatus {
  return typeof value === "string" && (FEEDBACK_STATUSES as readonly string[]).includes(value);
}

/** A reply is one line back, not a thread. */
export const MAX_REPLY_LENGTH = 280;

/**
 * The words a note's tester and the owner both read for where it stands.
 * A reciter request done is "Added": what it means for a reciter, and what
 * Add's own list says of a link.
 */
export function feedbackStateWord(note: {
  kind: FeedbackKind | null;
  status: FeedbackStatus | null;
  read: boolean;
}): string {
  if (note.status === "done") return note.kind === "reciter" ? "Added" : "Done";
  if (note.status === "looking") return "Looking into it";
  return note.read ? "Seen" : "Sent";
}

/**
 * Something the tester hasn't looked at: a status or a reply set after they
 * last opened Your feedback. Read off the two times rather than a flag, so a
 * second change after they looked lights it again.
 */
export function hasNewsFor(note: { changedAt: string | null; seenAt: string | null }): boolean {
  if (!note.changedAt) return false;
  return !note.seenAt || note.seenAt < note.changedAt;
}

/** The notification when the owner marks a note done; the note's own words, cut. */
export function doneText(kind: FeedbackKind | null, message: string): { title: string; body: string } {
  const first = (message.split("\n")[0] ?? "").trim();
  const body = first.length > 80 ? `${first.slice(0, 79).trimEnd()}…` : first;
  if (kind === "reciter") return { title: `${body} is in Layl`, body: "Your request" };
  if (kind === "problem") return { title: "Fixed", body };
  return { title: "Your idea is in", body };
}
