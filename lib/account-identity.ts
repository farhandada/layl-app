import type { Role } from "@/lib/auth";

/**
 * Who each of the two sign-ins is, for the account screen and its picture.
 *
 * There are no user rows (lib/auth.ts): one password for the owner, one for
 * testers. So a name is a property of the role, chosen by the user in Nov 2026
 * rather than read from anywhere — the owner is Farhan, whose app this is, and
 * a tester was "Musafir", a traveller passing through (still the fallback when
 * a tester has no name). Until then the screen said "Test account" with "Not a real account yet"
 * beside it, and the picture was a generic silhouette the user said looked
 * generated.
 *
 * The initial is drawn in Arabic, in the face the surah names already use, and
 * each role keeps its own colour so a glance says which one this phone is on.
 * Testers became real accounts in Nov 2026, each named by the owner when the
 * invite is made, so a tester's identity is built from that name by
 * `identityFor`: the listener's colours, the name, and its own first letter.
 * The owner's stays as chosen.
 */
export type AccountIdentity = {
  name: string;
  /** One Arabic letter: the first of the name as it is written in Arabic. */
  initial: string;
  roleLabel: string;
  /** Letter colour and ring, so the two sign-ins can't be mistaken. */
  ink: string;
  ring: string;
  /**
   * How far to raise the letter, in ems, so its ink rather than its line box
   * sits in the middle of the circle. Measured from Amiri Bold's glyph bounds:
   * ف is all above the baseline and lands high, م's tail hangs 0.53em below it
   * and lands low. Centred by the box alone, م sat visibly at the bottom left
   * of the circle in the Simulator.
   */
  lift: number;
  /** The same sideways: how far left to move it, in ems (`ARABIC_LETTERS`). */
  left?: number;
};

export const ACCOUNT_IDENTITY: Record<Role, AccountIdentity> = {
  admin: {
    name: "Farhan",
    initial: "ف",
    roleLabel: "Owner",
    ink: "var(--color-accent)",
    ring: "#1d3a31",
    lift: -0.107,
  },
  listener: {
    name: "Musafir",
    initial: "م",
    roleLabel: "Listener",
    ink: "#a5b4fc",
    ring: "#2a3160",
    lift: 0.286,
  },
};

/**
 * The colours an account can pick for its picture: the letter's or emblem's
 * ink, and a dark ring of the same hue. `green` and `indigo` are the two the
 * roles already had, so picking nothing and picking your role's own colour
 * look the same. There was a pink (`rose`) until the owner took it out, Nov
 * 2026; a stored `…:rose` now reads as no pick, like any unknown value.
 */
export const AVATAR_COLORS = {
  green: { ink: "var(--color-accent)", ring: "#1d3a31" },
  indigo: { ink: "#a5b4fc", ring: "#2a3160" },
  gold: { ink: "#f5c66a", ring: "#4a3a17" },
  sky: { ink: "#7dd3fc", ring: "#17384d" },
  sand: { ink: "#e7e2d6", ring: "#3b3a35" },
} as const;
export type AvatarColor = keyof typeof AVATAR_COLORS;
export const AVATAR_COLOR_IDS = Object.keys(AVATAR_COLORS) as AvatarColor[];

/**
 * The emblems, drawn in components/emblems.tsx, which says how the owner came
 * to these six. None of them is a person.
 */
export const EMBLEM_IDS = ["crescent", "lantern", "book", "mosque", "mat", "arch"] as const;
export type EmblemId = (typeof EMBLEM_IDS)[number];

/**
 * The letters an account can pick, each with how far to raise it so its ink
 * sits in the middle of the circle (see `lift` above). The person picks the
 * letter: it is never worked out from a name typed in Latin, where "A" is ا
 * for Ahmad and ع for Aisha and a wrong letter on someone's own name is worse
 * than the Latin one they had.
 *
 * Measured, not judged by eye, and in two parts. The glyph's own share is
 * canvas text metrics of the app's Amiri file at the weight the picture draws
 * it: half of (the font's ascent less its descent) less (the glyph's), which
 * gives ف -0.110 against the -0.107 the owner's letter was set to by hand.
 * The other 0.08em is the same for every letter and was found in the running
 * app, where each one sat that much low: Amiri is declared for Arabic only
 * (its unicode-range), so the line's baseline is laid out from the fallback
 * serif, not from Amiri. A page that loaded the font without a range showed
 * no such offset. With both, all thirty land within a thousandth of an em of
 * the middle, measured in the app. The owner's default ف above is left as
 * they chose it.
 *
 * `left` is the same sideways (Dec 14 2026, a tester's ح): the row centres a
 * letter by its advance, and the bowl of ح ج خ sweeps left of where its ink
 * is heaviest, so the ink sat 0.092em right of the middle, 5px on the account
 * screen's picture; ع غ 0.135em right, ر ز و 0.060em left. Measured as the
 * ink's own box against the circle's in WebKit at 200px, every letter; with
 * it all thirty are within 0.002em of the middle sideways.
 */
export const ARABIC_LETTERS: readonly { letter: string; lift: number; left: number }[] = [
  { letter: "ا", lift: -0.032, left: 0.01 }, { letter: "أ", lift: -0.178, left: 0.013 }, { letter: "إ", lift: 0.112, left: 0.063 },
  { letter: "ب", lift: 0.265, left: 0.01 }, { letter: "ت", lift: 0.081, left: 0.01 }, { letter: "ث", lift: 0.029, left: 0.01 },
  { letter: "ج", lift: 0.462, left: 0.092 }, { letter: "ح", lift: 0.462, left: 0.092 }, { letter: "خ", lift: 0.342, left: 0.092 },
  { letter: "د", lift: 0.131, left: 0.019 }, { letter: "ذ", lift: 0.005, left: 0.019 }, { letter: "ر", lift: 0.299, left: -0.06 },
  { letter: "ز", lift: 0.145, left: -0.06 }, { letter: "س", lift: 0.255, left: 0.01 }, { letter: "ش", lift: 0.086, left: 0.01 },
  { letter: "ص", lift: 0.248, left: 0.013 }, { letter: "ض", lift: 0.143, left: 0.013 }, { letter: "ط", lift: -0.025, left: 0.01 },
  { letter: "ظ", lift: -0.025, left: 0.01 }, { letter: "ع", lift: 0.328, left: 0.135 }, { letter: "غ", lift: 0.233, left: 0.135 },
  { letter: "ف", lift: -0.03, left: 0.013 }, { letter: "ق", lift: 0.1, left: 0.013 }, { letter: "ك", lift: -0.068, left: 0.013 },
  { letter: "ل", lift: -0.018, left: 0.013 }, { letter: "م", lift: 0.414, left: 0.01 }, { letter: "ن", lift: 0.056, left: 0.013 },
  { letter: "ه", lift: 0.169, left: 0.013 }, { letter: "و", lift: 0.292, left: -0.06 }, { letter: "ي", lift: 0.343, left: 0.013 },
];

/**
 * What an account chose for its picture. `initial` is the name's own first
 * letter, as before, in a colour of their choosing.
 */
export type Avatar =
  | { kind: "emblem"; emblem: EmblemId; color: AvatarColor }
  | { kind: "arabic"; letter: string; color: AvatarColor }
  | { kind: "initial"; color: AvatarColor };

/** As stored in Account.avatar: `emblem:crescent:gold`, `arabic:ع:sky`, `initial::sand`. */
export function formatAvatar(a: Avatar): string {
  const what = a.kind === "emblem" ? a.emblem : a.kind === "arabic" ? a.letter : "";
  return `${a.kind}:${what}:${a.color}`;
}

/**
 * Reads a stored picture, or null for anything that isn't one — an empty
 * column, or a value from a version that had an emblem this one doesn't.
 * Null draws the default, so a value that stops parsing costs the person
 * their pick and never the screen. The server runs what it is sent through
 * this too, which is the whole of its validation.
 */
export function parseAvatar(raw: string | null | undefined): Avatar | null {
  if (!raw) return null;
  const [kind, what, color] = raw.split(":");
  if (!(AVATAR_COLOR_IDS as string[]).includes(color)) return null;
  const c = color as AvatarColor;
  if (kind === "emblem" && (EMBLEM_IDS as readonly string[]).includes(what)) {
    return { kind, emblem: what as EmblemId, color: c };
  }
  if (kind === "arabic" && ARABIC_LETTERS.some((l) => l.letter === what)) {
    return { kind, letter: what, color: c };
  }
  if (kind === "initial" && what === "") return { kind, color: c };
  return null;
}

/** A picture's default colour: the one its role was drawn in before there was a choice. */
export function defaultColor(role: Role): AvatarColor {
  return role === "admin" ? "green" : "indigo";
}

/**
 * Who this sign-in is. A tester's name is theirs; the initial is its first
 * letter as typed, since there is no Arabic spelling of a name the owner
 * typed in Latin to take one from.
 *
 * `avatar` is what the account picked for itself, if anything: a colour, and
 * an Arabic letter or an emblem in place of the initial.
 */
export function identityFor(
  role: Role,
  name?: string | null,
  avatar?: Avatar | null,
): AccountIdentity & { emblem?: EmblemId } {
  let who: AccountIdentity;
  if (role === "admin" || !name) who = ACCOUNT_IDENTITY[role];
  else {
    const initial = [...name.trim()][0]?.toLocaleUpperCase() ?? "?";
    who = { ...ACCOUNT_IDENTITY.listener, name: name.trim(), initial, lift: 0.05 };
  }
  if (!avatar) return who;
  const tinted = { ...who, ...AVATAR_COLORS[avatar.color] };
  if (avatar.kind === "emblem") return { ...tinted, emblem: avatar.emblem };
  if (avatar.kind === "arabic") {
    const at = ARABIC_LETTERS.find((l) => l.letter === avatar.letter);
    return { ...tinted, initial: avatar.letter, lift: at?.lift ?? 0, left: at?.left ?? 0 };
  }
  return tinted;
}
