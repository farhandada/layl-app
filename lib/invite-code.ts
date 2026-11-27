/**
 * A tester's invite code: what their link carries and what they type on the
 * sign-in screen when the link can't help.
 *
 * It has to be typeable because of how iOS installs a web app: a link opened
 * in Safari signs Safari in, and the app added to the home screen keeps its
 * own cookies — so a tester who installs the app meets the sign-in screen
 * again and needs something to type there. Eight characters from an alphabet
 * with no 0/O, 1/I/L, shown as two groups of four; 31^8 is about 8.5e11,
 * against a sign-in limited to ten tries per address per ten minutes.
 *
 * Pure, so the Testers screen can format what the server stored.
 */
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const INVITE_CODE_LENGTH = 8;

export function newInviteCode(random: (n: number) => Uint8Array = randomBytes): string {
  // Rejection sampling, so every character is equally likely: 256 is not a
  // multiple of 31, and a plain modulo would favour the first nine.
  const limit = 256 - (256 % ALPHABET.length);
  let out = "";
  while (out.length < INVITE_CODE_LENGTH) {
    for (const b of random(16)) {
      if (b < limit && out.length < INVITE_CODE_LENGTH) out += ALPHABET[b % ALPHABET.length];
    }
  }
  return out;
}

function randomBytes(n: number): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(n));
}

/**
 * What someone typed, as stored: case, spaces and dashes don't matter. Null
 * when it can't be a code at all — which is also what tells the sign-in form
 * that what was typed is a password.
 */
export function normalizeInviteCode(typed: string): string | null {
  const cleaned = typed.toUpperCase().replace(/[\s\-–—_.]/g, "");
  if (cleaned.length !== INVITE_CODE_LENGTH) return null;
  for (const c of cleaned) if (!ALPHABET.includes(c)) return null;
  return cleaned;
}

/**
 * The code out of whatever followed `/join/` in a link: the code is the first
 * thing there, and anything after it is not ours to refuse.
 *
 * The first invite sent to a real tester (Nov 21 2026) arrived as
 * `/join/RBV2-KRDH%0ACode:%20RBV2-KRDH`: the copied message was two lines,
 * "Layl: <link>" and "Code: <code>", and pasted into iMessage the whole of it
 * became one link, its space and newline percent-encoded. Read strictly that
 * is sixteen characters and no code, and the tester was told their invite
 * wasn't active. Messaging apps also take a full stop or a bracket into a
 * link. So: the first eight characters of the alphabet, separators allowed
 * between them, ending where a ninth would make it some other code.
 *
 * Not for the sign-in box, where "can't be a code" is what says a password
 * was typed (normalizeInviteCode).
 */
export function inviteCodeFromLink(tail: string): string | null {
  const one = `[${ALPHABET}]`;
  const found = new RegExp(`^\\s*((?:${one}[\\s\\-–—_.]*){${INVITE_CODE_LENGTH}})(?!${one})`, "i").exec(tail);
  return found ? normalizeInviteCode(found[1]) : null;
}

/**
 * What the sign-in screen's eight boxes hold, from whatever reached the
 * field: typed letters, or a paste. A tester's invite is a message with the
 * link and the code in it (inviteMessage), and the natural thing is to copy
 * the whole of it — so a paste is searched for the code, the link's first,
 * and only then read letter by letter. Letters outside the alphabet are
 * dropped, since no code holds them, and it stops at eight.
 */
export function codeFromTyping(raw: string): string {
  const text = raw.toUpperCase();
  const one = `[${ALPHABET}]`;
  const whole = `(${one}{4})[-–—]?(${one}{4})(?![A-Z0-9])`;
  const found =
    new RegExp(`/JOIN/${whole}`).exec(text) ?? new RegExp(`(?:^|[^A-Z0-9])${whole}`).exec(text);
  if (found && text.length > INVITE_CODE_LENGTH + 1) return found[1] + found[2];
  let out = "";
  for (const c of text) {
    if (ALPHABET.includes(c) && out.length < INVITE_CODE_LENGTH) out += c;
  }
  return out;
}

/**
 * The name invites carry. The site answers on three (deploy/README.md) and
 * the owner's own Home Screen app was installed from an older one, so a link
 * built from "wherever this page is" handed a tester the old name.
 */
const HAND_OUT = "https://layl-app.duckdns.org";
const OLDER_NAMES = ["laylapp.duckdns.org", "quran-farhan.duckdns.org"];

/** The site's address to hand out, from the origin a screen is open on. */
export function handOutBase(origin: string): string {
  try {
    if (OLDER_NAMES.includes(new URL(origin).hostname)) return HAND_OUT;
  } catch {}
  return origin;
}

/** A tester's link, from the origin the Testers screen is open on. */
export function inviteLink(origin: string, code: string): string {
  return `${handOutBase(origin)}/join/${formatInviteCode(code)}`;
}

/**
 * The invite as text, for the share sheet and the clipboard.
 *
 * **It must not open with a word and a colon, and the link must not come
 * first.** iOS offers copied text to other apps as a link as well whenever
 * the whole of it parses as one, and Messages pastes the link: "Layl: <link>
 * / Code: <code>" has a scheme, `Layl:`, so it arrived as
 * `Layl:%20https://…/join/RBV2-KRDH%0ACode:%20RBV2-KRDH`, one link to an
 * address that isn't a code. Reproduced in the Simulator's Messages, where
 * the clipboard's own text still read correctly. A first line that is a
 * sentence with spaces in it is no scheme.
 */
export function inviteMessage(link: string, code: string): string {
  return `Try Layl, my Qur'an recitation app.\n${link}\nYour code is ${formatInviteCode(code)}`;
}

/** "K7QM2XPA" -> "K7QM-2XPA", the way it's shown and sent. */
export function formatInviteCode(code: string): string {
  return `${code.slice(0, 4)}-${code.slice(4)}`;
}
