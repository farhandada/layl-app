/**
 * The reciter a tester chooses when they send a recitation (Dec 10 2026, the
 * owner: "If it's an existing one, then they can just pick the name… you can
 * say make a new one, and then they can put it in and be good to go").
 *
 * Client-safe: the Add tab's sheet asks the same two questions on the phone
 * before anything is sent, and the server asks them again.
 *
 * A typed name is shown to everyone once its recitation is up, and it comes
 * from people the owner has never met (an open invite link), so it is held to
 * what a name is: letters in any script, spaces, and the joiners names use.
 * No digits, no links, no emoji. The owner renames from the reciter's page.
 *
 * The bigger risk is a second profile for someone already here ("Abdul
 * Basit" beside "Abdulbasit Abdulsamad"; the owner's one-profile-per-reciter
 * rule), so the sheet offers what a typed name probably means first
 * (`likelyReciters`), and an exact spelling of an existing reciter, or one of
 * their known other spellings, is that reciter (`sameReciter`).
 */
import { splitHonorific } from "@/lib/honorifics";
import { reciterAlsoKnownAs } from "@/lib/reciter-aliases";
import { nameOf, queryTokens, scoreName } from "@/lib/search-match";

export const MAX_RECITER_NAME = 60;

type Named = { id: string; name: string };

/**
 * A new reciter's name as it may be stored, or why not. Spaces collapsed; a
 * name typed all in small letters is given its capitals, since a phone's
 * keyboard often leaves them off and the library would show it as typed.
 */
export function cleanReciterName(raw: unknown): { ok: true; name: string } | { ok: false; error: string } {
  if (typeof raw !== "string") return { ok: false, error: "Type the reciter" };
  let name = raw.normalize("NFC").replace(/\s+/g, " ").trim();
  if (name.length < 2) return { ok: false, error: "Type the reciter" };
  if (name.length > MAX_RECITER_NAME) return { ok: false, error: `Up to ${MAX_RECITER_NAME} letters` };
  // Letters and marks of any script, spaces, and - ' ’ . as in "Al-Minshawi"
  // or "Abd al-Basit". Anything else is not part of a name.
  if (!/^[\p{L}\p{M}][\p{L}\p{M} '’.-]*$/u.test(name)) return { ok: false, error: "Letters only" };
  if (name === name.toLowerCase() && /[a-z]/.test(name)) {
    name = name.replace(/(^|[\s-])(\p{Ll})/gu, (_, gap: string, c: string) => gap + c.toUpperCase());
  }
  return { ok: true, name };
}

/** How a name is compared for sameness: no case, no marks, no joiners, no titles. */
function bare(text: string): string {
  return splitHonorific(text)
    .name.normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[\s'’.-]+/g, "");
}

/** The existing reciter a typed name spells exactly, or one of their known other spellings. */
export function sameReciter<T extends Named>(typed: string, reciters: readonly T[]): T | null {
  const want = bare(typed);
  if (!want) return null;
  return (
    reciters.find((r) => bare(r.name) === want || reciterAlsoKnownAs(r.name).some((a) => bare(a) === want)) ?? null
  );
}

/**
 * Existing reciters a typed name probably means, best first: search's own
 * scoring (every typed word part of the name or of another spelling), so
 * "abdul basit" finds Abdulbasit Abdulsamad as Search would.
 */
export function likelyReciters<T extends Named>(typed: string, reciters: readonly T[], limit = 3): T[] {
  const tokens = queryTokens(typed);
  if (tokens.length === 0) return [];
  return reciters
    .map((r) => ({ r, score: scoreName(tokens, nameOf(r.name), reciterAlsoKnownAs(r.name).map(nameOf)) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || a.r.name.localeCompare(b.r.name))
    .slice(0, limit)
    .map((x) => x.r);
}
