/**
 * A circle's board, as numbers: who is where tonight, and where each of them
 * is drawn in the sky. Pure, so the phone and `pnpm test:circles` share it.
 *
 * The board is the owner's pick E (Nov 24 2026, mockups/leaderboard): the
 * sign-in sky used as the leaderboard, each member a star that rises toward
 * the moon as they listen, the leader gold and you green, with the list
 * under it.
 */
import { formatInviteCode, handOutBase } from "@/lib/invite-code";

/** One member, as the board needs them. Names only, never an account's other data. */
export type Standing = {
  accountId: string;
  name: string;
  role: string;
  avatar: string | null;
  /** Today's listening on the viewer's date (lib/circles.ts says why the viewer's). */
  seconds: number;
};

export type Ranked = Standing & { rank: number; me: boolean };

/** Most minutes first; equal minutes share a place and are listed by name. */
export function rankStandings(list: Standing[], meId: string): Ranked[] {
  const sorted = [...list].sort(
    (a, b) => minutesOf(b.seconds) - minutesOf(a.seconds) || a.name.localeCompare(b.name),
  );
  const out: Ranked[] = [];
  sorted.forEach((s, i) => {
    const prev = out[i - 1];
    const rank = prev && minutesOf(prev.seconds) === minutesOf(s.seconds) ? prev.rank : i + 1;
    out.push({ ...s, rank, me: s.accountId === meId });
  });
  return out;
}

/**
 * Whole minutes, as shown. Ranking is on what is shown, so two people both
 * reading "12 min" are never 1st and 2nd by a few seconds nobody can see.
 */
export function minutesOf(seconds: number): number {
  return Math.floor(Math.max(0, seconds) / 60);
}

/**
 * Columns, in rank order. Neighbours in the ranking sit far apart across the
 * sky, because neighbours in the ranking are the ones near each other in
 * height, and their names would otherwise run into each other. The first is
 * left of the moon (top right), so the leader never sits behind it.
 */
const COLUMNS = [0.6, 0.24, 0.82, 0.42, 0.14, 0.7, 0.32, 0.9, 0.52, 0.2, 0.76, 0.38];

export type StarPlace = {
  accountId: string;
  /** 0 left edge, 1 right edge. */
  x: number;
  /** 0 at the water, 1 at the top of the sky. */
  y: number;
  kind: "lead" | "me" | "lit" | "dark";
  /** Diameter in px. */
  size: number;
};

/**
 * Height grows with the square root of minutes, so the first few minutes move
 * a star visibly (the nudge that matters most) and a 90-minute night doesn't
 * flatten everyone else onto the water. The scale tops out at the leader or
 * three goals, whichever is more, so one person's quiet five minutes don't
 * shoot them to the top of an empty sky.
 */
export function skyPlaces(ranked: Ranked[], goalSeconds: number): { stars: StarPlace[]; goalY: number } {
  const lead = Math.max(0, ...ranked.map((r) => r.seconds));
  const top = Math.max(lead, goalSeconds * 3, 60);
  const height = (s: number) => FLOOR + (1 - FLOOR) * Math.sqrt(Math.min(s, top) / top);
  const stars = ranked.map((r, i): StarPlace => {
    const dark = minutesOf(r.seconds) === 0;
    const isLead = !dark && r.rank === 1;
    return {
      accountId: r.accountId,
      x: COLUMNS[i % COLUMNS.length],
      y: dark ? 0.03 : height(r.seconds),
      kind: isLead ? "lead" : r.me ? "me" : dark ? "dark" : "lit",
      size: isLead ? 14 : dark ? 5 : r.seconds >= goalSeconds ? 10 : 8,
    };
  });
  return { stars, goalY: height(goalSeconds) };
}

/** Where a star with minutes starts: clear of the dark ones sitting on the water. */
const FLOOR = 0.14;

/** The link a circle is joined by. */
export function circleLink(origin: string, code: string): string {
  return `${handOutBase(origin)}/c/${formatInviteCode(code)}`;
}

/**
 * The invite as text. Opens with a sentence, never "Layl: <link>": iOS
 * pastes a whole text that parses as one link as that link, and "Layl:" is a
 * scheme (lib/invite-code.ts, inviteMessage, on the invite that broke).
 */
export function circleMessage(name: string, link: string): string {
  return `Join my circle “${name}” on Layl and see who listens most each day.\n${link}`;
}

export const MAX_MEMBERS = 12;
export const MAX_CIRCLES = 5;
export const MAX_NAME_LENGTH = 40;
