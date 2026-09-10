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
 * The suggestion box is off, and this is the whole switch for it.
 *
 * Turned off Sep 2026 — the feature works, it just isn't wanted yet. Flip this
 * to `true` and every part of it comes back at once: the row on the home page,
 * the public /suggest page, the write route, and the public carve-out in
 * proxy.ts that lets a non-admin reach those two. Nothing else has to be
 * remembered, which is the point of it living here rather than in four files.
 *
 * Off means **404**, not a hidden-but-working endpoint. /api/suggestions is a
 * public database write; leaving it answering while nothing links to it is a
 * surface with no reader behind it, since nothing in the app displays these —
 * `pnpm suggestions:export` does.
 *
 * Rows already submitted are untouched and still export. Turning this back on
 * loses nothing.
 *
 * Annotated `boolean` rather than left to infer `false`, so the checks against
 * it don't narrow to unreachable code while it's off.
 */
export const SUGGESTIONS_ENABLED: boolean = false;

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
