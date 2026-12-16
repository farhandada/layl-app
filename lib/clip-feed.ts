import { sceneFor, type SceneChoice } from "@/lib/clip-scene";
import { sectionEnds } from "@/lib/quran-sections";
import { themeOfPassage, themeShares } from "@/lib/quran-themes";
import "server-only";
import { Prisma } from "@/app/generated/prisma/client";
import { currentAccount } from "@/lib/account";
import { followAlongOffered, MEASURED_METHODS, parseAyahTimeline } from "@/lib/ayah-timeline";
import { creditOf as creditFor, isLiked, likedPlaces, likedShare, likedWeight, NO_TASTE, otherWeight, OUTSIDE_DAYS, tasteAt } from "@/lib/clip-rank";
import { lengthWeight, litAllTheWay, makeClips, noneBackToBack, pickWeighted, runWeight, SHORT_AYAH_LETTERS, themeWeight } from "@/lib/clips";
import { prisma } from "@/lib/prisma";
import { ayahOwnText, loadBySurah } from "@/lib/quran-corpus";
import { getTracksByIds } from "@/lib/queries";
import { timedAyat } from "@/lib/track-ayat";
import { describeSource, type CreditSource } from "@/lib/credits";
import type { PlayerTrack } from "@/lib/types";

/**
 * One screen of Discover's swipe feed: a passage of a recitation, the words
 * of its ayat with their times, and the recitation it comes from — so "Play
 * surah", the heart and the lock screen all have the real track.
 */
export type FeedClip = {
  /** Track and ayat: stable, so the phone can tell a clip it already has. */
  id: string;
  track: PlayerTrack;
  ayahFrom: number;
  ayahTo: number;
  /** In the audio as the phone plays it (edited time). */
  startSeconds: number;
  endSeconds: number;
  ayat: {
    ayah: number;
    text: string;
    translation: string | null;
    startSeconds: number;
    endSeconds: number;
    /**
     * When each word starts, in the same time as the ayah, where its words
     * measured cleanly (lib/word-light.ts); absent, the ayah lights whole.
     */
    wordStarts?: number[];
    /** Which word each start lights, where the reciter went back inside the ayah. */
    wordOrder?: number[];
  }[];
  following: boolean;
  /**
   * The night scene behind it and the scenes it could as well sit on
   * (lib/clip-scene.ts): what its ayat name, else its theme's mood. The
   * theme itself stays on the server; it is not a label to show.
   */
  scene: SceneChoice;
  /**
   * Who posted the recitation, opening the original where this passage
   * starts (lib/credits.ts, components/credit-line.tsx); null for a file
   * with no link.
   */
  credit: CreditSource | null;
};

/**
 * How many recitations are read for each clip wanted. A recitation can turn
 * out to hold no clip — no section of it short enough to be one, or a
 * timeline filed under a surah the track has since left — and reading a few
 * spare is cheaper than a second round trip. It was 2 while every recording
 * held a clip; since a clip is whole sections (Dec 6 2026) about 4 recordings
 * in 5 do.
 */
const SPARE = 4;

/**
 * Recordings found to hold no passage, and until when that is believed.
 * Since a clip is whole sections (Dec 6 2026) two recordings in five hold
 * none — every section of them runs past two minutes — and one reciter's
 * 114 hold seven between them: drawn blind, a Following page of that
 * reciter came back with two passages. A recording is only known to be
 * empty once its timeline is read, so what a page learns is kept here and
 * left out of the next draw, and a short page draws again (`MAX_DRAWS`).
 * Kept six hours, not for good: a timeline re-measured, or an edit, can
 * give a recording a passage.
 */
const noPassage = new Map<string, number>();
const NO_PASSAGE_MS = 6 * 3_600_000;
/** 4 × SPARE × count recordings read at most: past any one reciter's library. */
const MAX_DRAWS = 4;

/**
 * Recordings with any word measured. One with none holds no passage lit all
 * the way (litAllTheWay), and drawn anyway it costs a page its pick: on Dec
 * 11 2026 nine reciters (1,026 recordings) had none yet, and a page drawn
 * blind came back short until noPassage had learnt each one. Only ids come
 * back; on production that day the query read 8 MB of timelines in 95 ms,
 * so it is kept two minutes, and not at all in development (a test's
 * throwaway recordings are new each run).
 */
let worded: { ids: Set<string>; until: number } | null = null;
const WORDED_MS = 2 * 60_000;
/**
 * Every recording Discover may draw from, kept as `worded` is: the same for
 * every listener, and read on every draw (up to MAX_DRAWS a page) it was
 * ~3,100 rows, about 200 KB, each time.
 */
let candidates: { rows: { id: string; reciterId: string; surahNumber: number | null }[]; until: number } | null = null;
async function candidateTracks() {
  if (candidates && candidates.until > Date.now() && process.env.NODE_ENV === "production") return candidates.rows;
  const rows = await prisma.track.findMany({
    where: { publishedAt: { not: null }, surahNumber: { not: null }, ayahTimings: { not: Prisma.DbNull } },
    select: { id: true, reciterId: true, surahNumber: true },
  });
  candidates = { rows, until: Date.now() + WORDED_MS };
  return rows;
}

/** What a passage is cut from: the timeline and what places it. */
const TIMING_SELECT = {
  id: true,
  ayahTimings: true,
  editMap: true,
  durationSeconds: true,
  surahNumber: true,
  sourceUrl: true,
  sourceStartSeconds: true,
} as const;
type TimingRow = Prisma.TrackGetPayload<{ select: typeof TIMING_SELECT }>;
/** Read ahead when a queue runs past what the first read took. */
const LOAD_MORE = 4;

async function wordedTracks(): Promise<Set<string>> {
  if (worded && worded.until > Date.now() && process.env.NODE_ENV === "production") return worded.ids;
  const rows = await prisma.$queryRaw<{ id: string }[]>`
    SELECT id FROM "Track"
    WHERE "publishedAt" IS NOT NULL
      AND jsonb_typeof("ayahTimings"->'words') = 'array'
      AND jsonb_array_length("ayahTimings"->'words') > 0`;
  worded = { ids: new Set(rows.map((r) => r.id)), until: Date.now() + WORDED_MS };
  return worded.ids;
}

/**
 * The share of a surah's ayat short enough to be drawn large
 * (SHORT_AYAH_LETTERS), read once from the corpus. A recitation is drawn
 * before its passages are known, so this is what the draw can lean on:
 * Al-Mulk is 1.0, Al-Baqarah about a third.
 */
let shortShares: Map<number, number> | null = null;
function shortShare(surah: number | null): number {
  if (!shortShares) {
    shortShares = new Map();
    for (const [number, ayat] of loadBySurah()) {
      const short = ayat.filter((a) => ayahOwnText(number, a.ayah, a.text).length <= SHORT_AYAH_LETTERS).length;
      shortShares.set(number, ayat.length ? short / ayat.length : 1);
    }
  }
  return (surah && shortShares.get(surah)) || 0;
}

/**
 * How much a surah's length of ayah counts when a recitation is drawn: from
 * a third as often for a surah with no short ayat to as often as any for one
 * that is all short. With `lengthWeight` on the passage this is what makes
 * the feed mostly short ayat (the owner, Dec 4 2026) without leaving any
 * surah out.
 */
const LONG_SURAH_FLOOR = 0.3;

/** How many turns a reciter sits out after one of theirs is drawn. */
const SIT_OUT = 3;

/** A recitation this listener hearted, among its reciter's: half again as often. */
const OWN_HEART_LIFT = 1.5;


/**
 * Clips for the feed, picked fresh on every call.
 *
 * **Whose voice comes next is lib/clip-rank.ts** (the owner's picks, Dec 13
 * 2026; it replaces "ranked the way Instagram ranks Reels", Nov 24, which
 * was mostly reciters the person didn't know). About 7 places in 10 go to
 * reciters this person likes — listened to in Discover, followed, hearted,
 * or played elsewhere in Layl (`isLiked`, `likedShare`) — and the rest to
 * everyone else, each an even turn unless swiped past (`otherWeight`).
 * Someone new likes nobody yet, so their page is every reciter evenly.
 * Read from this account's rows alone: nobody's taste shapes anyone else's
 * feed, so there is no crowd weight, no count of everyone's hearts, and a
 * reciter with 114 recordings gets the turn of one with five. Newly added
 * recitations get no lift (the same picks; the Nov 23 quarter is gone).
 *
 * The places are dealt on the finished page (`likedPlaces`), each filled
 * from its own queue: a recording drawn can turn out to hold no passage,
 * and counted before that a liked reciter with few passages lost his share.
 * Inside a reciter a recitation is weighted by how short its surah's ayat
 * are (`shortShare`; the owner, Dec 4 2026, "shorter ayas predominantly"),
 * by this listener's themes (`themeWeight`, favoured never hidden) and by
 * their own heart on it; then the passage by `lengthWeight`. No reciter
 * twice running (`noneBackToBack`). Repeats are fine (the owner: "it can
 * repeat stuff"); what this phone saw lately waits while there is anything
 * else, except that a liked reciter all of whose recitations were seen
 * keeps his place with ones seen before.
 *
 * Only measured timelines (forced or published). Whisper's are right about
 * which ayat and loose about when, and a clip's whole promise is its edges.
 *
 * `following` narrows all of it to reciters the account follows.
 * `seen` is what the phone has been shown lately, left out while there is
 * anything else.
 */
export async function getClipFeed({
  count = 8,
  seen = [],
  following = false,
  pick,
}: {
  count?: number;
  seen?: string[];
  /** Only reciters this account follows: the feed's Following tab. */
  following?: boolean;
  /** Development only: the passage holding this ayah first (app/api/clips). */
  pick?: { surah: number; ayah: number };
} = {}): Promise<FeedClip[]> {
  let feed = await drawClipFeed({ count, seen, following, pick });
  // A short page: some of what was drawn held no passage. Those are now
  // known (noPassage), so draw again for the rest — first still leaving out
  // what the phone has seen, then, with nothing else left, from everything.
  for (let draws = 1; !pick && feed.length < count && draws < MAX_DRAWS; draws++) {
    const have = new Set(feed.map((c) => c.id));
    const shown = feed.map((c) => c.track.id);
    const more = await drawClipFeed({
      count: count - feed.length,
      seen: draws < MAX_DRAWS - 1 ? [...seen, ...shown] : shown,
      following,
    });
    feed = noneBackToBack([...feed, ...more.filter((c) => !have.has(c.id))], (c) => c.track.reciterId);
  }
  return feed;
}

async function drawClipFeed({
  count,
  seen,
  following,
  pick,
}: {
  count: number;
  seen: string[];
  following: boolean;
  pick?: { surah: number; ayah: number };
}): Promise<FeedClip[]> {
  const { accountId } = await currentAccount();
  const now = Date.now();
  const outsideSince = new Date(now - OUTSIDE_DAYS * 86_400_000).toISOString().slice(0, 10);
  // This account's rows only, every one of them: see the comment above.
  const [candidates, follows, listened, tastes, hearts, themeTastes, withWords] = await Promise.all([
    candidateTracks(),
    prisma.reciterFollow.findMany({ where: { accountId }, select: { reciterId: true } }),
    // Listening to the reciter anywhere in Layl this last month. Discover's
    // own minutes are in it too: time listened is the point.
    prisma.reciterListenDay.groupBy({
      by: ["reciterId"],
      where: { accountId, date: { gte: outsideSince } },
      _sum: { secondsListened: true },
    }),
    prisma.clipTaste.findMany({
      where: { accountId },
      select: { reciterId: true, stay: true, pass: true, quickRun: true, at: true },
    }),
    prisma.favorite.findMany({ where: { accountId }, select: { trackId: true } }),
    prisma.clipThemeTaste.findMany({ where: { accountId }, select: { theme: true, heard: true, skipped: true, liked: true } }),
    wordedTracks(),
  ]);
  // What this listener's own likes and stays say about each theme
  // (themeWeight): favoured or eased, never removed.
  const themeLean = new Map(themeTastes.map((t) => [t.theme, themeWeight(t.heard, t.skipped, t.liked)]));
  const leanOf = (theme: string | null) => (theme ? themeLean.get(theme) ?? 1 : 1);
  // A recitation's lean: its surah's themes, each by its share.
  const surahLean = (surah: number | null) => {
    if (!surah || themeLean.size === 0) return 1;
    let lean = 0;
    let covered = 0;
    for (const [theme, share] of themeShares(surah)) {
      lean += share * leanOf(theme);
      covered += share;
    }
    return covered > 0 ? lean : 1;
  };
  const surahOf = new Map(candidates.map((c) => [c.id, c.surahNumber]));
  const voiceOf = new Map(candidates.map((c) => [c.id, c.reciterId]));
  const followedIds = new Set(follows.map((f) => f.reciterId));
  const hearted = new Set(hearts.map((h) => h.trackId));
  const eligible = candidates.filter(
    (c) =>
      (!following || followedIds.has(c.reciterId)) &&
      withWords.has(c.id) &&
      !((noPassage.get(c.id) ?? 0) > now),
  );
  if (eligible.length === 0) return [];

  // What is known of this listener and each reciter (lib/clip-rank.ts).
  const tasteOf = new Map(tastes.map((t) => [t.reciterId, tasteAt({ ...t, at: t.at.getTime() }, now)]));
  const heartsOf = new Map<string, number>();
  for (const id of hearted) {
    const r = voiceOf.get(id);
    if (r) heartsOf.set(r, (heartsOf.get(r) ?? 0) + 1);
  }
  const outsideOf = new Map(listened.map((l) => [l.reciterId, l._sum.secondsListened ?? 0]));
  const known = (reciterId: string) => ({
    taste: tasteOf.get(reciterId) ?? NO_TASTE,
    credit: creditFor({
      follows: followedIds.has(reciterId),
      hearts: heartsOf.get(reciterId) ?? 0,
      outsideSeconds: outsideOf.get(reciterId) ?? 0,
    }),
  });

  const seenTracks = new Set(seen);
  const fresh = eligible.filter((c) => !seenTracks.has(c.id));
  // Everything seen: start over rather than show nothing.
  const pool = fresh.length > 0 ? fresh : eligible;

  const group = (rows: typeof eligible) => {
    const by = new Map<string, string[]>();
    for (const c of rows) by.set(c.reciterId, [...(by.get(c.reciterId) ?? []), c.id]);
    return by;
  };
  const byReciter = group(pool);
  const everyTrack = group(eligible);
  // The Following tab is one draw: everyone in it is followed, and split
  // in two a followed reciter being swiped past was alone among "the
  // others" and took their 3 places in 10 (more, with one liked) by himself.
  const liked = following
    ? []
    : [...everyTrack.keys()].filter((r) => {
        const k = known(r);
        return isLiked(k.taste, k.credit);
      });
  // A liked reciter with nothing unseen left keeps his place with what was
  // seen before: the owner is fine with repeats, and the 7 in 10 is theirs.
  for (const r of liked) if (!byReciter.has(r)) byReciter.set(r, everyTrack.get(r)!);
  const likedSet = new Set(liked);
  const others = [...byReciter.keys()].filter((r) => !likedSet.has(r));
  const share = likedShare(liked.length, others.length);

  // A recitation inside a reciter: one of a surah of short ayat more than
  // one of long, one on a theme this listener stays on, one they hearted.
  const pickTrack = (ids: string[]) =>
    pickWeighted(
      ids,
      (id) =>
        (hearted.has(id) ? OWN_HEART_LIFT : 1) *
        (LONG_SURAH_FLOOR + (1 - LONG_SURAH_FLOOR) * shortShare(surahOf.get(id) ?? null)) *
        surahLean(surahOf.get(id) ?? null),
      Math.random(),
    )!;

  /**
   * `n` recitations in the order they'd be played, a reciter drawn by weight
   * each time, sitting out the next few turns so a page is several voices.
   * Not "everyone once, then round again", as it was: a round hands every
   * reciter a place whatever his weight, and a page that has to reach past
   * recordings with no passage got to the end of the round, where the
   * reciters swiped past were waiting.
   */
  const draw = (reciters: string[], weightOf: (reciterId: string) => number, n: number) => {
    const picked: string[] = [];
    const left = new Map(reciters.map((r) => [r, weightOf(r)]));
    const resting: string[] = [];
    while (n > 0 && left.size > 0) {
      // At most half the others sit out, or with two reciters they took
      // strict turns and the weights did nothing. (slice(-0) is everything,
      // hence the guard.)
      const sitting = Math.min(SIT_OUT, Math.floor((left.size - 1) / 2));
      const rest = sitting > 0 ? resting.slice(-sitting) : [];
      const open = [...left].filter(([r]) => !rest.includes(r));
      let at = Math.random() * open.reduce((a, [, w]) => a + w, 0);
      let reciter = open[0][0];
      for (const [r, w] of open) {
        reciter = r;
        if ((at -= w) <= 0) break;
      }
      const tracks = (byReciter.get(reciter) ?? []).filter((id) => !picked.includes(id));
      if (tracks.length === 0) {
        left.delete(reciter);
        continue;
      }
      picked.push(pickTrack(tracks));
      resting.push(reciter);
      n--;
    }
    return picked;
  };
  // Spare in each queue: about one recording in five holds no passage.
  const likedQueue = draw(
    liked,
    (r) => likedWeight(known(r).taste, known(r).credit),
    share > 0 ? Math.ceil(count * share) * SPARE + SPARE : 0,
  );
  const otherQueue = draw(
    others,
    (r) => otherWeight(known(r).taste, known(r).credit),
    share < 1 ? Math.ceil(count * (1 - share)) * SPARE + SPARE : 0,
  );

  // Asked for (development only): every recording of that surah ahead of
  // the draw, since the first may have no measured timeline.
  const asked = pick ? eligible.filter((c) => c.surahNumber === pick.surah).map((c) => c.id) : [];
  // Timelines are read as the page needs them, a few at a time, never the
  // whole spare queue: a page of 8 used about 10 of the ~40 it drew, and
  // reading all 40 timelines (11 KB each, 95 KB for Al-Baqarah) on every
  // draw is what spent Neon's 5 GB of transfer by Dec 16 2026.
  const timingOf = new Map<string, TimingRow>();
  const trackOf = new Map<string, Awaited<ReturnType<typeof getTracksByIds>>[number]>();
  const loaded = new Set<string>();
  const load = async (want: string[]) => {
    const miss = [...new Set(want)].filter((id) => !loaded.has(id));
    if (miss.length === 0) return;
    for (const id of miss) loaded.add(id);
    const [timings, tracks] = await Promise.all([
      prisma.track.findMany({
        where: { id: { in: miss }, publishedAt: { not: null } },
        select: TIMING_SELECT,
      }),
      getTracksByIds(miss),
    ]);
    for (const t of timings) timingOf.set(t.id, t);
    for (const t of tracks) trackOf.set(t.id, t);
  };

  const feed: FeedClip[] = [];
  /** The passage of this recording for the feed, or null where it holds none. */
  const passageOf = (id: string): FeedClip | null => {
    const row = timingOf.get(id);
    const track = trackOf.get(id);
    if (!row || !track) return null;
    const timeline = parseAyahTimeline(row.ayahTimings);
    // Same refusal as the follow-along route: a timeline measured for one
    // surah under a track since filed as another would put the old surah's
    // words under the new name.
    const none = () => void noPassage.set(id, now + NO_PASSAGE_MS);
    if (!timeline || timeline.surahNumber !== row.surahNumber) { none(); return null; }
    if (!MEASURED_METHODS.includes(timeline.method)) { none(); return null; }
    // A clip is the Arabic lit as it is recited: on a timeline that can't be
    // read along with, it would show the wrong ayah (lib/read-along.ts).
    if (!followAlongOffered(timeline)) { none(); return null; }

    const ayat = timedAyat(timeline, row);
    // An ayah the slide will light word by word: words measured, and as many
    // starts as it shows words (the same test as the slide's `willLight`).
    const litByWord = (a: (typeof ayat)[number]) => {
      if (!a.wordStarts) return false;
      const n = a.text.split(/\s+/).filter(Boolean).length;
      return a.wordOrder ? a.wordOrder.every((k) => k < n) : a.wordStarts.length === n;
    };
    // By time, not by number: a reciter who goes back has an ayah twice.
    const insideOf = (c: { startSeconds: number; endSeconds: number }) =>
      ayat.filter((a) => a.ayah > 0 && a.startSeconds >= c.startSeconds - 0.01 && a.endSeconds <= c.endSeconds + 0.01);
    // Whole sections of the surah only (lib/clips.ts): a passage that makes
    // sense on its own, or none from this recording. And only one lit word
    // by word all the way (litAllTheWay, the owner's ask Dec 11 2026).
    const clips = makeClips(ayat, sectionEnds(row.surahNumber)).filter((c) => {
      const inside = insideOf(c);
      return litAllTheWay(inside.filter(litByWord).length, inside.length);
    });
    if (clips.length === 0) { none(); return null; }
    const holding = pick && row.surahNumber === pick.surah
      ? clips.find((c) => c.ayahFrom <= pick.ayah && c.ayahTo >= pick.ayah)
      : undefined;
    // Only the first asked-for recording that has the ayah leads; the rest
    // fall back to the ordinary draw.
    if (pick && row.surahNumber === pick.surah && !holding) return null;
    // Which passage of the recitation: mostly one of short ayat (lengthWeight)
    // that runs no more than two minutes (runWeight).
    const clip =
      holding && feed.length === 0
        ? holding
        : pickWeighted(
            clips,
            (c) =>
              lengthWeight(Math.max(0, ...insideOf(c).map((a) => a.text.length))) *
              runWeight(c.endSeconds - c.startSeconds) *
              leanOf(row.surahNumber ? themeOfPassage(row.surahNumber, c.ayahFrom, c.ayahTo) : null),
            Math.random(),
          )!;
    const inside = insideOf(clip);
    return {
      id: `${id}:${clip.ayahFrom}-${clip.ayahTo}`,
      track,
      ayahFrom: clip.ayahFrom,
      ayahTo: clip.ayahTo,
      startSeconds: clip.startSeconds,
      endSeconds: clip.endSeconds,
      ayat: inside.map((a) => ({
        ayah: a.ayah,
        text: a.text,
        translation: a.translation ?? null,
        startSeconds: a.startSeconds,
        endSeconds: a.endSeconds,
        ...(a.wordStarts ? { wordStarts: a.wordStarts } : {}),
        ...(a.wordOrder ? { wordOrder: a.wordOrder } : {}),
      })),
      following: followedIds.has(track.reciterId),
      credit: null,
      scene: sceneFor({
        id: `${id}:${clip.ayahFrom}-${clip.ayahTo}`,
        theme: row.surahNumber ? themeOfPassage(row.surahNumber, clip.ayahFrom, clip.ayahTo) : null,
        meanings: inside.map((a) => a.translation ?? null),
        longestAyahLetters: Math.max(0, ...inside.map((a) => a.text.length)),
      }),
    };
  };
  // The places first, so the first read takes about what the page will use
  // from each queue (one in five holds no passage), in one round trip.
  const places = likedPlaces(count, share, Math.random());
  const wanted = (n: number) => Math.ceil(n * 1.25) + 1;
  const likedN = places.filter(Boolean).length;
  await load([
    ...asked,
    ...likedQueue.slice(0, wanted(likedN)),
    ...otherQueue.slice(0, wanted(places.length - likedN)),
  ]);

  // The asked-for passage first, from the first recording that holds it.
  const used = new Set<string>();
  for (const id of asked) {
    if (feed.length > 0) break;
    const clip = passageOf(id);
    used.add(id);
    if (clip) feed.push(clip);
  }
  // Then each place from its own queue, and from the other once its own
  // has run dry (nobody liked yet, or a Following tab of liked reciters).
  const next = async (queue: string[]): Promise<FeedClip | null> => {
    while (queue.length) {
      const id = queue.shift()!;
      if (used.has(id)) continue;
      used.add(id);
      if (!loaded.has(id)) await load([id, ...queue.filter((q) => !used.has(q)).slice(0, LOAD_MORE - 1)]);
      const clip = passageOf(id);
      if (clip) return clip;
    }
    return null;
  };
  for (const forLiked of places.slice(0, count - feed.length)) {
    const [own, other] = forLiked ? [likedQueue, otherQueue] : [otherQueue, likedQueue];
    const clip = (await next(own)) ?? (await next(other));
    if (!clip) break;
    feed.push(clip);
  }
  // Who posted each, in one query for the page (what the Credits sheet asks
  // one at a time), each opening its video where the passage starts.
  const urls = [...new Set(feed.map((c) => timingOf.get(c.track.id)?.sourceUrl).filter((u): u is string => !!u))];
  const credits = urls.length
    ? await prisma.sourceCredit.findMany({
        where: { sourceUrl: { in: urls } },
        select: { sourceUrl: true, channel: true, postedAt: true, pageUrl: true, reachable: true },
      })
    : [];
  const creditOf = new Map(credits.map((c) => [c.sourceUrl, c]));
  for (const c of feed) {
    const row = timingOf.get(c.track.id)!;
    c.credit = describeSource(row, row.sourceUrl ? (creditOf.get(row.sourceUrl) ?? null) : null, c.startSeconds);
  }
  // Again on what survived: a recitation with no usable passage drops out
  // and can leave two by one reciter side by side.
  return pick ? feed : noneBackToBack(feed, (c) => c.track.reciterId);
}
