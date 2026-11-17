import type { Role } from "@/lib/auth";

/**
 * Who each of the two sign-ins is, for the account screen and its picture.
 *
 * There are no user rows (lib/auth.ts): one password for the owner, one for
 * testers. So a name is a property of the role, chosen by the user in Nov 2026
 * rather than read from anywhere — the owner is Farhan, whose app this is, and
 * a tester is "Musafir", a traveller passing through, which is what a tester
 * is. Until then the screen said "Test account" with "Not a real account yet"
 * beside it, and the picture was a generic silhouette the user said looked
 * generated.
 *
 * The initial is drawn in Arabic, in the face the surah names already use, and
 * each role keeps its own colour so a glance says which one this phone is on.
 * When real accounts arrive this is the one file that becomes a lookup.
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
