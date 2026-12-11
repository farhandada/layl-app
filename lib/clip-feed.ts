import { sceneFor, type SceneChoice } from "@/lib/clip-scene";
import { sectionEnds } from "@/lib/quran-sections";
import { themeOfPassage, themeShares } from "@/lib/quran-themes";
import "server-only";
import { Prisma } from "@/app/generated/prisma/client";
import { currentAccount } from "@/lib/account";
import { followAlongOffered, MEASURED_METHODS, parseAyahTimeline } from "@/lib/ayah-timeline";
import { lengthWeight, litAllTheWay, makeClips, noneBackToBack, pickWeighted, runWeight, SHORT_AYAH_LETTERS, tasteWeight, themeWeight } from "@/lib/clips";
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
 * What counts as newly added, and how much of a page it gets. The owner, Nov
 * 23 2026: Discover "only has old stuff" after 107 recitations were added that
 * day. They were in it — 7 of 64 passages sampled — at exactly the share two
 * reciters of fifteen get, since the draw is by reciter; nothing in it knew
 * what was new. Spotify answers that with new releases up front. So a quarter
 * of each page, every fourth passage, is drawn from what was published in the
 * last two weeks, one reciter at a time like the rest; with nothing new it is
 * the ordinary draw.
 */
const NEW_DAYS = 14;
const NEW_EVERY = 4;

/** The share of a page from reciters this person already knows. */
const FAMILIAR_SHARE = 0.3;

/**
 * How everyone responds to a reciter in the feed, as a multiplier. The same
 * heard-through against swiped-past as one person's taste, over all accounts,
 * square-rooted so the crowd tilts the draw without drowning out the person.
 */
function crowdWeight(heard: number, skipped: number): number {
  return Math.sqrt(tasteWeight(heard, skipped));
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


/**
 * Clips for the feed, picked fresh on every call.
 *
 * **Ranked the way Instagram ranks Reels** (the owner, Nov 24 2026: "look at
 * how Instagram does … and just copy that"). What Instagram has said about
 * its Reels feed: mostly from accounts you don't follow; ordered by how
 * likely you are to watch to the end, like or share, judged from your own
 * activity *and* from how everyone else responds to that reel and creator;
 * not one creator back to back; fresh posts given a lift. So: about 70% of
 * a page from reciters this person doesn't already know (`FAMILIAR_SHARE`;
 * it was half), each reciter weighted by this person's taste (heard through
 * or swiped past, tasteWeight) and by everyone's (`crowdWeight`, the same
 * signal summed over every account), a recitation inside a reciter weighted
 * by how many accounts hearted it and by how short its surah's ayat are
 * (`shortShare`; then the passage itself by `lengthWeight`: the owner, Dec 4
 * 2026, "shorter ayas predominantly"), no reciter twice running
 * (`noneBackToBack`), and the newly added quarter below. Repeats are fine
 * (the owner: "it can repeat stuff"); what this phone saw lately waits
 * while there is anything else. Familiar is anyone followed, listened to,
 * or heard through in the feed. Within each share a reciter is
 * drawn first and a recitation of theirs second, weighted by tasteWeight and
 * by the square root of how much of them there is: drawn by recitation
 * alone, ten reciters with all 114 surahs would be 99% of the feed and an
 * uploaded recording would never surface; drawn by reciter alone, someone
 * with two recordings would loop the same two.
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
  const [candidates, follows, listened, tastes, crowd, hearts, themeTastes, withWords] = await Promise.all([
    prisma.track.findMany({
      where: { publishedAt: { not: null }, surahNumber: { not: null }, ayahTimings: { not: Prisma.DbNull } },
      select: { id: true, reciterId: true, surahNumber: true, publishedAt: true },
    }),
    prisma.reciterFollow.findMany({ where: { accountId }, select: { reciterId: true } }),
    prisma.reciterListenDay.groupBy({ by: ["reciterId"], where: { accountId } }),
    prisma.clipTaste.findMany({ where: { accountId }, select: { reciterId: true, heard: true, skipped: true } }),
    prisma.clipTaste.groupBy({ by: ["reciterId"], _sum: { heard: true, skipped: true } }),
    prisma.favorite.groupBy({ by: ["trackId"], _count: { _all: true } }),
    // This account's own rows only: a theme's weight is never a crowd's.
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
  const crowdOf = new Map(crowd.map((c) => [c.reciterId, crowdWeight(c._sum.heard ?? 0, c._sum.skipped ?? 0)]));
  const heartsOf = new Map(hearts.map((h) => [h.trackId, h._count._all]));
  const surahOf = new Map(candidates.map((c) => [c.id, c.surahNumber]));
  const voiceOf = new Map(candidates.map((c) => [c.id, c.reciterId]));
  const followedIds = new Set(follows.map((f) => f.reciterId));
  const now = Date.now();
  const eligible = candidates.filter(
    (c) =>
      (!following || followedIds.has(c.reciterId)) &&
      withWords.has(c.id) &&
      !((noPassage.get(c.id) ?? 0) > now),
  );
  if (eligible.length === 0) return [];

  const taste = new Map(tastes.map((t) => [t.reciterId, t]));
  const familiar = new Set([
    ...follows.map((f) => f.reciterId),
    ...listened.map((l) => l.reciterId),
    ...tastes.filter((t) => t.heard > t.skipped).map((t) => t.reciterId),
  ]);

  const seenTracks = new Set(seen);
  const fresh = eligible.filter((c) => !seenTracks.has(c.id));
  // Everything seen: start over rather than show nothing.
  const pool = fresh.length > 0 ? fresh : eligible;

  const byReciter = new Map<string, string[]>();
  for (const c of pool) byReciter.set(c.reciterId, [...(byReciter.get(c.reciterId) ?? []), c.id]);
  const weightOf = (reciterId: string) => {
    const t = taste.get(reciterId);
    return (
      tasteWeight(t?.heard ?? 0, t?.skipped ?? 0) *
      (crowdOf.get(reciterId) ?? 1) *
      Math.sqrt(byReciter.get(reciterId)?.length ?? 0)
    );
  };
  // A recitation inside a reciter: one hearted by more accounts comes up
  // more, and one of a surah of short ayat more than one of long.
  const pickTrack = (ids: string[]) =>
    pickWeighted(
      ids,
      (id) =>
        (1 + (heartsOf.get(id) ?? 0)) *
        (LONG_SURAH_FLOOR + (1 - LONG_SURAH_FLOOR) * shortShare(surahOf.get(id) ?? null)) *
        surahLean(surahOf.get(id) ?? null),
      Math.random(),
    )!;

  const wanted = count * SPARE;
  const picked: string[] = [];
  const draw = (reciters: string[], n: number) => {
    const left = new Map(reciters.map((r) => [r, weightOf(r)]));
    const used = new Set<string>();
    while (n > 0 && left.size > 0) {
      let at = Math.random() * [...left.values()].reduce((a, b) => a + b, 0);
      let reciter = [...left.keys()][0];
      for (const [r, w] of left) {
        reciter = r;
        if ((at -= w) <= 0) break;
      }
      const tracks = (byReciter.get(reciter) ?? []).filter((id) => !picked.includes(id));
      // One clip a reciter per pass, so a page is several voices; a second
      // pass starts once everyone has had a turn.
      left.delete(reciter);
      used.add(reciter);
      if (tracks.length > 0) {
        picked.push(pickTrack(tracks));
        n--;
      }
      if (left.size === 0 && n > 0) {
        const again = [...used].filter((r) => (byReciter.get(r) ?? []).some((id) => !picked.includes(id)));
        if (again.length === 0) break;
        for (const r of again) left.set(r, weightOf(r));
        used.clear();
      }
    }
  };
  // Newly added first: a reciter at a time, so a day's import of one voice
  // doesn't take the whole quarter.
  const since = Date.now() - NEW_DAYS * 86_400_000;
  const newByReciter = new Map<string, string[]>();
  for (const c of pool) {
    if (c.publishedAt && c.publishedAt.getTime() >= since) {
      newByReciter.set(c.reciterId, [...(newByReciter.get(c.reciterId) ?? []), c.id]);
    }
  }
  const added: string[] = [];
  const freshWanted = Math.ceil(wanted / NEW_EVERY);
  const rounds = [...newByReciter.values()].map((ids) => [...ids].sort(() => Math.random() - 0.5));
  while (added.length < freshWanted && rounds.some((r) => r.length > 0)) {
    for (const r of rounds.sort(() => Math.random() - 0.5)) {
      const id = r.pop();
      if (id && added.length < freshWanted) added.push(id);
    }
  }
  picked.push(...added);

  const all = [...byReciter.keys()];
  const known = all.filter((r) => familiar.has(r));
  const unknown = all.filter((r) => !familiar.has(r));
  // With nobody familiar yet — a new tester — the whole page is discovery,
  // and the other way round for a library of one reciter.
  const share = known.length && unknown.length ? Math.round(wanted * FAMILIAR_SHARE) : known.length ? wanted : 0;
  draw(known, share);
  draw(unknown, wanted - picked.length);
  if (picked.length < wanted) draw(known, wanted - picked.length);
  // The two shares were drawn one after the other; the feed alternates
  // nothing, it is shuffled — and then the new ones are dealt back in at
  // every NEW_EVERY-th place, so a page that stops early still holds them.
  const rest = picked.filter((id) => !added.includes(id));
  for (let i = rest.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [rest[i], rest[j]] = [rest[j], rest[i]];
  }
  picked.length = 0;
  let f = 0;
  for (let i = 0; rest.length || f < added.length; i++) {
    if (i % NEW_EVERY === 1 && f < added.length) picked.push(added[f++]);
    else if (rest.length) picked.push(rest.shift()!);
    else picked.push(added[f++]);
  }

  // Asked for (development only): every recording of that surah ahead of
  // the draw, since the first may have no measured timeline.
  const asked = pick ? eligible.filter((c) => c.surahNumber === pick.surah).map((c) => c.id) : [];
  const ids = [...asked, ...noneBackToBack(picked.filter((id) => !asked.includes(id)), (id) => voiceOf.get(id) ?? id)];
  const [timings, tracks] = await Promise.all([
    prisma.track.findMany({
      where: { id: { in: ids }, publishedAt: { not: null } },
      select: {
        id: true,
        ayahTimings: true,
        editMap: true,
        durationSeconds: true,
        surahNumber: true,
        sourceUrl: true,
        sourceStartSeconds: true,
      },
    }),
    getTracksByIds(ids),
  ]);
  const timingOf = new Map(timings.map((t) => [t.id, t]));
  const trackOf = new Map(tracks.map((t) => [t.id, t]));

  const feed: FeedClip[] = [];
  for (const id of ids) {
    if (feed.length >= count) break;
    const row = timingOf.get(id);
    const track = trackOf.get(id);
    if (!row || !track) continue;
    const timeline = parseAyahTimeline(row.ayahTimings);
    // Same refusal as the follow-along route: a timeline measured for one
    // surah under a track since filed as another would put the old surah's
    // words under the new name.
    const none = () => void noPassage.set(id, now + NO_PASSAGE_MS);
    if (!timeline || timeline.surahNumber !== row.surahNumber) { none(); continue; }
    if (!MEASURED_METHODS.includes(timeline.method)) { none(); continue; }
    // A clip is the Arabic lit as it is recited: on a timeline that can't be
    // read along with, it would show the wrong ayah (lib/read-along.ts).
    if (!followAlongOffered(timeline)) { none(); continue; }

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
    if (clips.length === 0) { none(); continue; }
    const holding = pick && row.surahNumber === pick.surah
      ? clips.find((c) => c.ayahFrom <= pick.ayah && c.ayahTo >= pick.ayah)
      : undefined;
    // Only the first asked-for recording that has the ayah leads; the rest
    // fall back to the ordinary draw.
    if (pick && row.surahNumber === pick.surah && !holding) continue;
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
    feed.push({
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
    });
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
