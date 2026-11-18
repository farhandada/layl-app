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

/** "K7QM2XPA" -> "K7QM-2XPA", the way it's shown and sent. */
export function formatInviteCode(code: string): string {
  return `${code.slice(0, 4)}-${code.slice(4)}`;
}
