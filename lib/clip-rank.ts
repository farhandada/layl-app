/**
 * How Discover decides whose voice comes next, for one listener. Pure: the
 * database is read in lib/clip-feed.ts and written in app/api/clips, and
 * everything they decide is decided here, so each of the owner's picks is a
 * check in `pnpm test:clip-rank`.
 *
 * The owner's picks, by question card, Dec 13 2026 (a tester's friend: the
 * feed "isn't for him" — reciters he swipes past keep coming, and too many
 * strangers):
 *
 *  - about 7 passages in 10 from reciters this person likes, 3 from others
 *    (it was 3 and 7), the 7 reached as they come to like more: one liked
 *    reciter is about 1 in 4, two is half, three or more the full 7;
 *  - a reciter swiped past fades fast — three quick swipes and he is nearly
 *    gone — and comes back rarely, in case taste changes; never hidden;
 *  - no buttons: all of it is learnt quietly;
 *  - time listened in Discover says the most; a follow, a heart, and
 *    listening to the reciter outside Discover add to it;
 *  - staying counts by how long, in full at a minute or the whole passage
 *    (before, only a swipe inside 5s or the very end of the passage counted,
 *    and a passage runs up to three minutes: most swipes taught nothing);
 *  - recent counts more: what was noticed halves every month, and a reciter
 *    swiped away is back near a fair turn in about six weeks;
 *  - someone new gets an even mix, and the 3 in 10 are even too: every
 *    reciter a fair turn, nobody's taste shaping anyone else's feed.
 *
 * What the big feeds say they do, for the same reasons: TikTok and Reels
 * rank on expected play time and watching to the end above likes; Spotify
 * counts 30s as a stream; Kuaishou's D2Q paper (KDD 2022) shows raw
 * "fraction watched" punishes long clips, hence the cap at a minute; taste
 * that moves is the discounted bandit (Raj & Kalyani 2017). None of them
 * publish a constant: every number below is ours, each checked against a
 * listener written out by hand in the test.
 */

/** What Discover has noticed of one listener and one reciter (ClipTaste). */
export type Taste = {
  /** Listening, graded: 1 for each passage stayed on a minute or to its end. */
  stay: number;
  /** Passages swiped past in their first seconds. */
  pass: number;
  /** Quick swipes in a row, with no real listen between. */
  quickRun: number;
  /** When this was last written: `stay`, `pass` and `quickRun` are as of then. */
  at: number;
};

export const NO_TASTE: Taste = { stay: 0, pass: 0, quickRun: 0, at: 0 };

/** Under this much of a passage played, a swipe is a swipe past (as before). */
export const QUICK_SECONDS = 5;
/** Staying counts in full here, however long the passage runs. */
export const FULL_STAY_SECONDS = 60;
/** `stay` and `pass` halve in this long ("recent counts more", a month). */
export const TASTE_HALF_LIFE_DAYS = 30;
/**
 * The run of quick swipes halves faster than what it is made of, or a
 * reciter swiped away would still be at a quarter of a turn after the six
 * weeks the owner was told: at 10 days he is at 0.57 of one.
 */
export const RUN_HALF_LIFE_DAYS = 10;
/**
 * The least a reciter is ever drawn, against 1 for someone never heard:
 * "nearly gone", and still "once in a long while". With 28 reciters and
 * nobody liked that is one slide in about 280; a floor of 0.03 (the first
 * recipe tried) made it one in 2,500, which is hidden by another name.
 */
export const FADE_FLOOR = 0.1;

const DAY = 86_400_000;

/** `taste` as it stands at `now`: older listening counts for less. */
export function tasteAt(taste: Taste, now: number): Taste {
  const days = Math.max(0, now - taste.at) / DAY;
  if (!taste.at || days === 0) return { ...taste, at: now };
  const fade = 0.5 ** (days / TASTE_HALF_LIFE_DAYS);
  return {
    stay: taste.stay * fade,
    pass: taste.pass * fade,
    quickRun: taste.quickRun * 0.5 ** (days / RUN_HALF_LIFE_DAYS),
    at: now,
  };
}

/**
 * How much one visit to a passage says, 0 to 1: nothing for a swipe past,
 * all of it for a minute or the whole passage, by time between. Against the
 * shorter of the passage and a minute, so a three-minute passage left at 70s
 * is a full listen and not "39% watched".
 */
export function stayed(seconds: number, lengthSeconds: number): number {
  if (!(seconds >= QUICK_SECONDS)) return 0;
  const full = Math.max(QUICK_SECONDS, Math.min(lengthSeconds, FULL_STAY_SECONDS));
  return Math.min(1, seconds / full);
}

/**
 * `taste` after a passage of this reciter was left with `seconds` of it
 * played. A swipe past counts against and lengthens the run; staying counts
 * for, by how long, and never against: 25s on each of ten passages is
 * someone listening, and scored as part-failures it put the reciter below a
 * stranger. Half a listen or more ends the run of swipes.
 *
 * `already` is what an earlier report of the same visit said: the app left
 * 20s in and the passage finished on coming back is one listen to the end,
 * so only the difference is added.
 */
export function afterListen(taste: Taste, seconds: number, lengthSeconds: number, now: number, already = 0): Taste {
  const t = tasteAt(taste, now);
  if (!(seconds > 0) || !(seconds > already)) return t;
  if (seconds < QUICK_SECONDS) return already > 0 ? t : { ...t, pass: t.pass + 1, quickRun: t.quickRun + 1 };
  const r = stayed(seconds, lengthSeconds);
  return { ...t, stay: t.stay + r - stayed(already, lengthSeconds), quickRun: r >= 0.5 ? 0 : t.quickRun };
}

/** A follow is the surest sign there is. */
export const FOLLOW_CREDIT = 4;
/** Each recitation of theirs hearted, up to three. */
export const HEART_CREDIT = 2;
export const HEART_CREDIT_MAX = 6;
/** Listening to them outside Discover in the last month: 1 per ten minutes. */
export const OUTSIDE_SECONDS_PER_CREDIT = 600;
export const OUTSIDE_CREDIT_MAX = 4;
export const OUTSIDE_DAYS = 30;

/**
 * What a listener has done about a reciter away from the feed's own
 * counting, in the same unit as `stay` (one passage listened to). Read fresh
 * at each draw, so an unfollow or a heart taken back is gone at once.
 */
export function creditOf({ follows, hearts, outsideSeconds }: { follows: boolean; hearts: number; outsideSeconds: number }): number {
  return (
    (follows ? FOLLOW_CREDIT : 0) +
    Math.min(HEART_CREDIT_MAX, hearts * HEART_CREDIT) +
    Math.min(OUTSIDE_CREDIT_MAX, outsideSeconds / OUTSIDE_SECONDS_PER_CREDIT)
  );
}

/** 0 to 1, a half for a reciter nothing is known of. */
export function affinity(taste: Taste, credit: number): number {
  const liked = taste.stay + credit;
  return (liked + 1) / (liked + taste.pass + 2);
}

/** Halved for each quick swipe in the run. */
export function fade(taste: Taste): number {
  return 0.5 ** taste.quickRun;
}

/**
 * Listened to at least this much (in passages) before a reciter is "liked":
 * two passages, a little under so that two listened to this week still
 * count once the days between have faded them (2 was missed by the seconds
 * between one post and the next).
 */
export const LIKED_MIN_CREDIT = 1.8;
export const LIKED_MIN_AFFINITY = 0.6;

/**
 * Whether this is one of the listener's reciters, for the 7 in 10: two
 * passages' worth of listening (or a follow, a heart, twenty minutes outside
 * Discover), more for than against, and not being swiped past right now —
 * two quick swipes running and he is out of the liked share until a real
 * listen, or the share would keep handing slides to a voice being refused.
 */
export function isLiked(taste: Taste, credit: number): boolean {
  return taste.stay + credit >= LIKED_MIN_CREDIT && affinity(taste, credit) >= LIKED_MIN_AFFINITY && taste.quickRun < 2;
}

export const LIKED_SHARE_MAX = 0.7;
export const LIKED_SHARE_EACH = 0.25;

/** The share of a page from liked reciters: grows with how many there are. */
export function likedShare(liked: number, others: number): number {
  if (liked === 0) return 0;
  if (others === 0) return 1;
  return Math.min(LIKED_SHARE_MAX, LIKED_SHARE_EACH * liked);
}

/** Among liked reciters: the better liked the more, squared so it shows. */
export function likedWeight(taste: Taste, credit: number): number {
  return Math.max(FADE_FLOOR, affinity(taste, credit) ** 2 * fade(taste));
}

/**
 * Among everyone else: an even turn (1) for a reciter never heard or
 * listened to, less only for one swiped past. One quick swipe is a third of
 * a turn, two an eighth, three the floor.
 */
export function otherWeight(taste: Taste, credit: number): number {
  return Math.max(FADE_FLOOR, Math.min(1, 2 * affinity(taste, credit)) * fade(taste));
}

/**
 * Which places on a page of `count` go to a liked reciter. Decided by
 * place and not by how many of each were drawn: a recording can turn out to
 * hold no passage after it is drawn (lib/clip-feed.ts), and a liked reciter
 * with few passages silently lost his share. `offset` in [0, 1) is the
 * page's luck: over many pages the share comes out exact.
 */
export function likedPlaces(count: number, share: number, offset: number): boolean[] {
  return Array.from({ length: count }, (_, i) => Math.floor((i + 1) * share + offset) > Math.floor(i * share + offset));
}
