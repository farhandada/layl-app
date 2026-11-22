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
export const FEEDBACK_KINDS = ["reciter", "feature", "problem"] as const;
export type FeedbackKind = (typeof FEEDBACK_KINDS)[number];

export const FEEDBACK_LABELS: Record<FeedbackKind, string> = {
  // "Request", the owner's word for it when they asked for its own button
  // on Home (Nov 22 2026).
  reciter: "Request a reciter",
  feature: "Suggest a feature",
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

export function isFeedbackKind(value: unknown): value is FeedbackKind {
  return typeof value === "string" && (FEEDBACK_KINDS as readonly string[]).includes(value);
}
