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
  /** This week's listening, Sunday to today, on the viewer's dates (`weekStartKey`). */
  weekSeconds: number;
  /**
   * The same week a day at a time, Sunday first, one entry per day so far
   * (`weekDayKeys`): the board's Day by day sheet (the owner's pick 2, Dec 10
   * 2026: a friend wanted to see the week per day). Members only, as the rest.
   */
  weekDays: number[];
  /** Whether they have met their own goal today. The goal's size never leaves the server. */
  metGoal: boolean;
  /** Joined in the last day: "New" beside their name on the board. */
  isNew: boolean;
};

export type Ranked = Standing & { rank: number; me: boolean };

/**
 * The second line of a circle's row on Home. Before you have listened, a
 * place is only a low number ("You're 4th of 5") and reads as losing, in
 * circles that are for keeping each other going (the owner, Nov 29 2026).
 * So until you have, it counts who has, the Circles notification's own
 * words; your place comes back once you have (1 of
 * mockups/circle-home-cases, "whatever's best", Dec 5 2026).
 */
export function circleRowLine(c: { count: number; listened: number; rank: number; meListened: boolean }): string {
  if (c.count <= 1) return "Just you · Invite friends";
  // Tied at zero, everyone was "1st" (the owner's pick, Nov 29 2026).
  if (c.listened === 0) return "No one has listened yet";
  if (!c.meListened) return `${c.listened} of ${c.count} listened today`;
  return `You're ${ordinal(c.rank)} of ${c.count} today`;
}

export function ordinal(n: number): string {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  return `${n}${({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[n % 10] ?? "th"}`;
}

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
 * The board with your own row counted on to `liveSeconds` (today's listening
 * as this phone has it, components/use-live-today.ts), ranked again, today
 * and the week alike. The rest are as the server last read them. Your row
 * is the one this phone knows better than the server: it was up to 45s
 * behind (a report every 15s, the board re-read every 30s), so you could
 * see yourself 2nd on a board where you'd passed them (the owner, Dec 12
 * 2026). Never lower than the server's figure, and the tick stays the
 * server's: "met" is said once, by the report that met it.
 */
export function withLiveSeconds(today: Ranked[], liveSeconds: number | null): { today: Ranked[]; week: Ranked[] } {
  const mine = today.find((r) => r.me);
  const delta = mine && liveSeconds !== null ? Math.max(0, liveSeconds - mine.seconds) : 0;
  const meId = mine?.accountId ?? "";
  const list: Standing[] = today.map((r) =>
    r.me && delta > 0
      ? {
          ...r,
          seconds: r.seconds + delta,
          weekSeconds: r.weekSeconds + delta,
          weekDays: r.weekDays.map((s, i) => (i === r.weekDays.length - 1 ? s + delta : s)),
        }
      : r,
  );
  return { today: rankStandings(list, meId), week: rankStandings(weekStandings(list), meId) };
}

/**
 * The week's board: the same members ranked on the week's minutes, and no
 * tick. The owner, Dec 4 2026: "No need to show goal met. Maybe just the
 * mins." The week is there so a day missed can be made up, not to grade it.
 */
export function weekStandings(list: Standing[]): Standing[] {
  return list.map((s) => ({ ...s, seconds: s.weekSeconds, metGoal: false }));
}

/**
 * The Sunday a week starts on, for a YYYY-MM-DD date: weeks run Sunday to
 * Saturday (the owner, Dec 13 2026: "the final day of the week should be
 * Saturday … the week should reset on Sunday"; until then it was Saturday
 * to Friday). Date keys are calendar dates, so the
 * arithmetic is done at UTC noon, which no zone's offset can tip into
 * another day.
 */
export function weekStartKey(today: string): string {
  const d = new Date(`${today}T12:00:00Z`);
  // getUTCDay is Sunday 0 … Saturday 6: the days since Sunday.
  d.setUTCDate(d.getUTCDate() - d.getUTCDay());
  return d.toISOString().slice(0, 10);
}

/** Every date key from the week's Sunday to `today`, in order. */
export function weekDayKeys(today: string): string[] {
  const keys: string[] = [];
  const d = new Date(`${weekStartKey(today)}T12:00:00Z`);
  for (let i = 0; i < 7; i++) {
    const key = d.toISOString().slice(0, 10);
    keys.push(key);
    if (key >= today) break;
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return keys;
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
export function skyPlaces(
  ranked: Ranked[],
  goalSeconds: number,
  { week = false }: { week?: boolean } = {},
): { stars: StarPlace[]; goalY: number } {
  const lead = Math.max(0, ...ranked.map((r) => r.seconds));
  // The week keeps the same floor: it is only the scale, never drawn, and
  // it stops Sunday's first few minutes reading as the top of the sky.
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
      // The week shows no goal, so no star is drawn bigger for one.
      size: isLead ? 14 : dark ? 5 : week ? 9 : r.seconds >= goalSeconds ? 10 : 8,
    };
  });
  return { stars, goalY: height(goalSeconds) };
}

/** Where a star with minutes starts: clear of the dark ones sitting on the water. */
const FLOOR = 0.14;

/* The sky in pixels. Fixed heights, not ratios: the labels need the same room
   on every phone, and a ratio gave a 375pt screen less sky for the same
   number of names. Only the width varies, and the board measures it. */
export const SKY_HEIGHT = 470;
export const WATER = 46;
/** Where the stars may sit: under the title, above the water. */
export const STARS_TOP = 168;
export const STARS_BOTTOM = SKY_HEIGHT - WATER - 26;
/** The moon's box, from the top right (StreakMoon at 66px, top 60, right 20). */
const MOON = { right: 20, top: 60, size: 66 };
const EDGE = 10;
const LABEL_H = 16;
const GAP = 5;
/** Room kept either side of a name. */
const PAD = 5;
/** The goal label's distance off its line: clear of the largest star (14px) sitting on it. */
export const GOAL_OFF = 8;

export function yToPx(y: number): number {
  return Math.round(STARS_BOTTOM - y * (STARS_BOTTOM - STARS_TOP));
}

/**
 * A name on the sky: long ones are cut, since a label runs across the sky,
 * not down a list, and cut shorter on a crowded board (8 or more), where
 * twelve full names had nowhere to go. The list under the sky has them whole.
 */
export function skyName(name: string, members = 1): string {
  const max = members >= 8 ? 9 : 12;
  return name.length > max ? `${name.slice(0, max - 1).trimEnd()}…` : name;
}

/**
 * Width of a 12px bold label, estimated, for the first paint only: the board
 * measures the real text once its font is in (`measuredWidth` in
 * components/circle-board.tsx). Generous on purpose — measured in WebKit,
 * "Muhammad Ibr…" is 121px and "Member A." 79 — since an estimate too wide
 * leaves air and one too narrow lets two names touch.
 */
export function labelWidth(text: string, minutes: string): number {
  return Math.ceil(text.length * 9.4 + (minutes ? minutes.length * 7.4 + 4 : 0));
}

type Box = { x: number; y: number; w: number; h: number };

function overlap(a: Box, b: Box): number {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

export type LabelPlace = {
  accountId: string;
  /** Left edge of the label, px from the sky's left. */
  left: number;
  /** Top of the label, px from the sky's top. */
  top: number;
  width: number;
};

/** `box.x` is the label's left edge, px; `side` says it hugs the right end. */
export type GoalLabelPlace = { side: "left" | "right"; above: boolean; box: Box };

/**
 * Where every name and the goal's own label go, so none sits on another, on
 * a star, on the moon or off the edge. Before it each name was centred under
 * its star whatever was there, and a member a little over the goal had their
 * name written through YOUR 5 MIN GOAL (the owner's screenshot, Nov 24 2026).
 *
 * The goal label goes first, to whichever end and side of its line is
 * clearest of the stars and their usual labels; then each name in rank order
 * tries under its star, over it, and the same pushed to either side, taking
 * the first spot that touches nothing and, failing that, the one that touches
 * least. Names are checked against stars as well as names, since a dot under
 * a word reads as a full stop in the wrong place.
 */
export function labelPlaces(
  stars: StarPlace[],
  labels: { accountId: string; width: number }[],
  goalY: number,
  goalLabelWidth: number,
  width: number,
): { labels: LabelPlace[]; goal: GoalLabelPlace } {
  const widthOf = new Map(labels.map((l) => [l.accountId, l.width]));
  const px = stars.map((s) => ({ s, cx: s.x * width, cy: yToPx(s.y), w: widthOf.get(s.accountId) ?? 60 }));
  const clampX = (x: number, w: number) => Math.max(EDGE, Math.min(width - EDGE - w, x));
  const dots: Box[] = px.map(({ s, cx, cy }) => ({ x: cx - s.size / 2 - 2, y: cy - s.size / 2 - 2, w: s.size + 4, h: s.size + 4 }));
  const moon: Box = { x: width - MOON.right - MOON.size, y: MOON.top, w: MOON.size, h: MOON.size };
  const under = ({ s, cx, cy, w }: (typeof px)[number]): Box => ({ x: clampX(cx - w / 2, w), y: cy + s.size / 2 + GAP, w, h: LABEL_H });

  const lineY = yToPx(goalY);
  const goalW = goalLabelWidth;
  // Along the line in steps, over it and under it, nearest the left first:
  // with stars sitting on the line (everyone just at the goal) the two ends
  // alone both landed on a star in the Simulator. A star under the label
  // costs far more than a name's usual spot, which can still move.
  const goalSpots: GoalLabelPlace[] = [];
  for (const above of [true, false]) {
    for (let x = 20; x <= width - 20 - goalW; x += 8) {
      goalSpots.push({ side: "left", above, box: { x, y: above ? lineY - GOAL_OFF - 14 : lineY + GOAL_OFF, w: goalW, h: 14 } });
    }
    const right = width - 20 - goalW;
    goalSpots.push({ side: "right", above, box: { x: right, y: above ? lineY - GOAL_OFF - 14 : lineY + GOAL_OFF, w: goalW, h: 14 } });
  }
  const labelsUsual = px.map(under);
  const goal = goalSpots.reduce(
    (best, spot) => {
      const cost =
        dots.reduce((n, b) => n + 20 * overlap(spot.box, b), 0) +
        labelsUsual.reduce((n, b) => n + overlap(spot.box, b), 0);
      return cost < best.cost ? { spot, cost } : best;
    },
    { spot: goalSpots[0], cost: Infinity },
  ).spot;

  // The dashed line too: a name it runs through reads as struck out, which
  // the Simulator showed once the label itself was out of the way.
  const line: Box = { x: 20, y: lineY - 2, w: width - 40, h: 4 };
  const placed: Box[] = [goal.box, moon, line];
  const out: LabelPlace[] = [];
  for (const [i, p] of px.entries()) {
    const { s, cx, cy, w } = p;
    const below = cy + s.size / 2 + GAP;
    const above = cy - s.size / 2 - GAP - LABEL_H;
    // Nearest first: right under, right over, then a row further each way,
    // for a crowd at one height (everyone at the goal, or nobody yet). A
    // label lower than the sky can show, or into the title, is not offered.
    // A dark star (no minutes yet) only ever takes the spot right by it: a
    // whole circle at zero sits in one row on the water, and stacking their
    // names in rows below read as nobody's in particular.
    const ys: number[] = [];
    for (let k = 0; k < (s.kind === "dark" ? 1 : 6); k++) {
      const down = below + k * (LABEL_H + 2);
      const up = above - k * (LABEL_H + 2);
      if (down + LABEL_H <= SKY_HEIGHT - 4) ys.push(down);
      // No higher than 8px over the top star: above that is the Today /
      // This week switch and its green line (Dec 5 2026, measured in the
      // Simulator: the line sits 13px over STARS_TOP).
      if (up >= STARS_TOP - 8) ys.push(up);
    }
    const xs = [cx - w / 2, cx - w + 8, cx - 8, cx - w - 12, cx + 12];
    const others = dots.filter((_, j) => j !== i);
    let best: { box: Box; cost: number } | null = null;
    for (const y of ys) {
      for (const x of xs) {
        const box = { x: clampX(x, w), y, w, h: LABEL_H };
        // Checked with room either side, so two names never run on as one.
        const padded = { x: box.x - PAD, y: box.y, w: box.w + 2 * PAD, h: box.h };
        const cost = [...placed, ...others].reduce((n, b) => n + overlap(padded, b), 0);
        if (!best || cost < best.cost) best = { box, cost };
        if (cost === 0) break;
      }
      if (best?.cost === 0) break;
    }
    // A name with nowhere free is left off rather than written over another
    // (the list under the sky names everyone) — but only a dark star's: one
    // with minutes keeps its least-crowded spot, since that's the race.
    if (best!.cost > 0 && s.kind === "dark") continue;
    placed.push(best!.box);
    out.push({ accountId: s.accountId, left: best!.box.x, top: best!.box.y, width: w });
  }
  return { labels: out, goal };
}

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

/**
 * What was typed or pasted into "Join a circle", as the text to look the
 * circle up by: the code out of a link if there is one, else what was typed.
 * The link is looked for first because a pasted invite is a sentence with
 * the circle's name in it, and a name can be eight letters of the code's own
 * alphabet ("brothers").
 */
export function circleCodeFrom(raw: string): string {
  const linked = /\/c\/([A-Za-z0-9]{4}[-–—]?[A-Za-z0-9]{4})(?![A-Za-z0-9])/.exec(raw);
  return (linked ? linked[1] : raw).trim();
}

/**
 * Eight, down from twelve (the owner, Dec 11 2026: "cap it at 8"). Lowering
 * it only stops new joins: a circle already past eight keeps everyone in it.
 */
export const MAX_MEMBERS = 8;
/** Three, down from five (the owner's pick, Nov 29 2026; kept Dec 11): circles are family and close friends. */
export const MAX_CIRCLES = 3;
export const MAX_NAME_LENGTH = 40;
