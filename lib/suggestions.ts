/**
 * The parts of the suggestion box both sides need to agree on.
 *
 * Pure and client-importable, like lib/edit-map.ts beside lib/audio-edit.ts:
 * the route that writes these pulls in Prisma, so the sheet can't import its
 * constants without dragging the database client into the browser bundle.
 *
 * Keeping the category list here rather than spelling it out twice is the
 * point — a select offering a value the route's enum rejects fails only at
 * submit, after the note has already been typed.
 */

/**
 * Long enough for a paragraph of context, short enough that the column stays
 * something you'd read in a terminal. Mirrored into the textarea's maxLength
 * and enforced again server-side, where the actual rule lives.
 */
export const MAX_MESSAGE_LENGTH = 1000;

/** Below this many characters left, the counter appears. */
export const COUNTER_THRESHOLD = 100;

export const SUGGESTION_CATEGORIES = [
  { value: "feature", label: "Feature request" },
  { value: "bug", label: "Bug report" },
  { value: "content", label: "Content request" },
  { value: "other", label: "Other" },
] as const;

export type SuggestionCategory =
  (typeof SUGGESTION_CATEGORIES)[number]["value"];

/** The same four values as a tuple, for the route's `z.enum`. */
export const SUGGESTION_CATEGORY_VALUES = SUGGESTION_CATEGORIES.map(
  (c) => c.value,
) as unknown as [SuggestionCategory, ...SuggestionCategory[]];
