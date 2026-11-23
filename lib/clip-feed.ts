import "server-only";
import { Prisma } from "@/app/generated/prisma/client";
import { currentAccount } from "@/lib/account";
import { followAlongOffered, MEASURED_METHODS, parseAyahTimeline } from "@/lib/ayah-timeline";
import { makeClips, tasteWeight } from "@/lib/clips";
import { prisma } from "@/lib/prisma";
import { getTracksByIds } from "@/lib/queries";
import { timedAyat } from "@/lib/track-ayat";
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
  ayat: { ayah: number; text: string; translation: string | null; startSeconds: number; endSeconds: number }[];
  following: boolean;
};

/**
 * How many recitations are read for each clip wanted. A recitation can turn
 * out to hold no clip — every ayah longer than a clip may be, or a timeline
 * filed under a surah the track has since left — and reading a few spare is
 * cheaper than a second round trip.
 */
const SPARE = 2;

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

/**
 * Clips for the feed, picked fresh on every call.
 *
 * **Half from reciters this person already listens to, half from the rest**
 * (the owner left the mix to me, Nov 2026): all-familiar is the library you
 * already have with the middles cut out, and all-new is a stranger's feed
 * that never plays the voice you came for. Familiar is anyone followed,
 * listened to, or heard through in the feed. Within each half a reciter is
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
  const { accountId } = await currentAccount();
  const [candidates, follows, listened, tastes] = await Promise.all([
    prisma.track.findMany({
      where: { publishedAt: { not: null }, surahNumber: { not: null }, ayahTimings: { not: Prisma.DbNull } },
      select: { id: true, reciterId: true, surahNumber: true, publishedAt: true },
    }),
    prisma.reciterFollow.findMany({ where: { accountId }, select: { reciterId: true } }),
    prisma.reciterListenDay.groupBy({ by: ["reciterId"], where: { accountId } }),
    prisma.clipTaste.findMany({ where: { accountId }, select: { reciterId: true, heard: true, skipped: true } }),
  ]);
  const followedIds = new Set(follows.map((f) => f.reciterId));
  const eligible = following ? candidates.filter((c) => followedIds.has(c.reciterId)) : candidates;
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
  const pool = fresh.length >= count ? fresh : eligible;

  const byReciter = new Map<string, string[]>();
  for (const c of pool) byReciter.set(c.reciterId, [...(byReciter.get(c.reciterId) ?? []), c.id]);
  const weightOf = (reciterId: string) => {
    const t = taste.get(reciterId);
    return tasteWeight(t?.heard ?? 0, t?.skipped ?? 0) * Math.sqrt(byReciter.get(reciterId)?.length ?? 0);
  };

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
        picked.push(tracks[Math.floor(Math.random() * tracks.length)]);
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
  const half = known.length && unknown.length ? Math.ceil(wanted / 2) : known.length ? wanted : 0;
  draw(known, half);
  draw(unknown, wanted - picked.length);
  if (picked.length < wanted) draw(known, wanted - picked.length);
  // The two halves were drawn one after the other; the feed alternates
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
  const ids = [...asked, ...picked.filter((id) => !asked.includes(id))];
  const [timings, tracks] = await Promise.all([
    prisma.track.findMany({
      where: { id: { in: ids }, publishedAt: { not: null } },
      select: { id: true, ayahTimings: true, editMap: true, durationSeconds: true, surahNumber: true },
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
    if (!timeline || timeline.surahNumber !== row.surahNumber) continue;
    if (!MEASURED_METHODS.includes(timeline.method)) continue;
    // A clip is the Arabic lit as it is recited: on a timeline that can't be
    // read along with, it would show the wrong ayah (lib/read-along.ts).
    if (!followAlongOffered(timeline)) continue;

    const ayat = timedAyat(timeline, row);
    const clips = makeClips(ayat);
    if (clips.length === 0) continue;
    const holding = pick && row.surahNumber === pick.surah
      ? clips.find((c) => c.ayahFrom <= pick.ayah && c.ayahTo >= pick.ayah)
      : undefined;
    // Only the first asked-for recording that has the ayah leads; the rest
    // fall back to the ordinary draw.
    if (pick && row.surahNumber === pick.surah && !holding) continue;
    const clip = holding && feed.length === 0 ? holding : clips[Math.floor(Math.random() * clips.length)];

    // By time, not by number: a reciter who goes back has an ayah twice.
    const inside = ayat.filter(
      (a) => a.ayah > 0 && a.startSeconds >= clip.startSeconds - 0.01 && a.endSeconds <= clip.endSeconds + 0.01,
    );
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
      })),
      following: followedIds.has(track.reciterId),
    });
  }
  return feed;
}
