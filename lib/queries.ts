import { artworkUrlFor, initialsArtworkUrlFor } from "@/lib/artwork-url";
import { surahArtUrl, trackArtUrl } from "@/lib/surah-art";
import { followAlongOffered, MEASURED_METHODS, parseAyahTimeline } from "@/lib/ayah-timeline";
import { ayahStart } from "@/lib/track-ayat";
import { parseVerse } from "@/lib/verse-query";
import { juzSurahs, nameOf, queryTokens, scoreName, scoreTrack, worthShowing } from "@/lib/search-match";
import { reciterAlsoKnownAs } from "@/lib/reciter-aliases";
import { surahAlsoKnownAs } from "@/lib/surah-aliases";
import { isWholeSurah, SURAH_AYAH_COUNTS, SURAH_NAMES, SURAH_NAMES_ARABIC } from "@/lib/surahs";
import "server-only";
import { prisma } from "@/lib/prisma";
import { cache } from "react";
import { cookies } from "next/headers";
import { currentAccount } from "@/lib/account";
import { localDateKey } from "@/lib/local-date";
import { onRepeatMonths, onRepeatOrder, RECENT_DAYS } from "@/lib/on-repeat";
import { accountZone } from "@/lib/day-zone-store";
import { dateKeyIn, TIME_ZONE_COOKIE } from "@/lib/time-zone";
import { getProfileStreak, getStreak } from "@/lib/listen-days";
import type { ProfileStreak, StreakView } from "@/lib/streak";
import { KAHF, kahfIsDue, minutesSinceJumuahBegan } from "@/lib/home-shelves";
import { sunsetMinutes } from "@/lib/sunset";
import { getMyCircles, type CircleSummary } from "@/lib/circles";
import { circleToday } from "@/lib/circle-day";
import { clockIn } from "@/lib/time-zone";
import type { LibraryItem, PlayerTrack, ReciterSummary, SurahMatch, VerseMatch } from "@/lib/types";
import type { LastPlayed } from "@/lib/reciter-place";

/** Everything a track row needs to become a PlayerTrack. */
/**
 * Left out of every list query. A timeline is the whole recitation's ayah
 * times (~5MB of JSON across the library) and nothing built from these rows
 * reads it — /ayat and the aligner select it themselves. A library shuffle
 * pulled all of it from Neon and parsed it on the 1GB VM, per tap.
 */
const TRACK_OMIT = { ayahTimings: true } as const;

/**
 * What a track row carries for the person asking: their heart and where they
 * got to. Every list goes through this, so a new screen is per-person without
 * thinking about it — the owner and each tester see their own, never each
 * other's.
 */
function trackIncludeFor(accountId: string) {
  return {
    reciter: { select: { id: true, name: true, photoUrl: true } },
    favorites: { where: { accountId }, select: { trackId: true } },
    trackStates: { where: { accountId }, select: { resumePositionSeconds: true } },
  } as const;
}

async function trackInclude() {
  return trackIncludeFor((await currentAccount()).accountId);
}

type TrackRow = {
  id: string;
  title: string;
  audioUrl: string;
  coverUrl: string | null;
  durationSeconds: number;
  surahName: string | null;
  surahNumber: number | null;
  ayahStart: number | null;
  ayahEnd: number | null;
  trimOffsetSeconds: number | null;
  loudnessLufs: number | null;
  truePeakDb: number | null;
  originalAudioUrl: string | null;
  editMap: unknown;
  /** Optional: a row selected without it is taken as published. */
  publishedAt?: Date | null;
  detectionMethod: "title" | "audio" | "ocr" | "manual" | null;
  detectionConfidence: number | null;
  needsReview: boolean;
  reciter: { id: string; name: string; photoUrl: string | null };
  favorites: { trackId: string }[];
  trackStates: { resumePositionSeconds: number | null }[];
};

function toPlayerTrack(row: TrackRow): PlayerTrack {
  return {
    id: row.id,
    title: row.title,
    audioUrl: row.audioUrl,
    coverUrl: row.coverUrl,
    // The same fallback the player draws (components/track-art.tsx): a
    // track's own cover, else its reciter's photo, else the surah's tile,
    // else — no surah — the reciter's initials.
    artworkUrl:
      artworkUrlFor(row.coverUrl ?? row.reciter.photoUrl) ??
      surahArtUrl(row.surahNumber) ??
      initialsArtworkUrlFor(row.reciter.name),
    durationSeconds: row.durationSeconds,
    surahName: row.surahName,
    surahNumber: row.surahNumber,
    ayahStart: row.ayahStart,
    ayahEnd: row.ayahEnd,
    reciterId: row.reciter.id,
    reciterName: row.reciter.name,
    reciterPhotoUrl: row.reciter.photoUrl,
    trimOffsetSeconds: row.trimOffsetSeconds,
    loudnessLufs: row.loudnessLufs,
    truePeakDb: row.truePeakDb,
    // The original is only kept once something has been edited, so its presence
    // is what "can be reset" means.
    hasEdits: row.originalAudioUrl !== null,
    isDraft: row.publishedAt === null,
    publishedAtMs: row.publishedAt ? row.publishedAt.getTime() : null,
    // Any play event writes this listener's own TrackState row (app/api/plays).
    heardByYou: row.trackStates.length > 0,
    originalAudioUrl: row.originalAudioUrl,
    // Carried raw; the editor parses it so reopening a track shows the edits
    // already on it instead of a blank slate.
    editMap: row.editMap ?? null,
    resumePositionSeconds: row.trackStates[0]?.resumePositionSeconds ?? null,
    detectionMethod: row.detectionMethod,
    detectionConfidence: row.detectionConfidence,
    needsReview: row.needsReview,
    isFavorite: row.favorites.length > 0,
  };
}

/**
 * Surah order first, then where in the surah it starts — the order you'd
 * expect to listen in. A whole surah has a null ayahStart, so nulls first
 * puts it ahead of its excerpts. Title used to come straight after surah,
 * which listed Al-Baqarah 255 before Al-Baqarah 1-5 whenever its title
 * happened to sort first (owner, Nov 30 2026: earlier ayat come first).
 */
//
// From the same ayah, the longer first: a whole surah typed out as 1–286 is
// whole (isWholeSurah) and goes ahead of a 1–5 from the same reciter. It
// sorted after it on `ayahEnd: "asc"`, whose nulls Postgres also puts last
// (bug dive, Dec 1 2026). A blank end is the surah's end, so nulls first.
const TRACK_ORDER = [
  { surahNumber: "asc" },
  { ayahStart: { sort: "asc", nulls: "first" } },
  { ayahEnd: { sort: "desc", nulls: "first" } },
  { title: "asc" },
] as const;

/**
 * `withRecitations` for the browse screens: a reciter whose only recitation
 * is a draft (the queue files new work as drafts) showed as "0 recitations"
 * on Reciters, Library, Home and Search and opened onto an empty page —
 * testers included. The pickers (Add form, Edit details) still need them.
 */
export async function getReciters(
  { withRecitations = false }: { withRecitations?: boolean } = {},
): Promise<ReciterSummary[]> {
  const rows = await prisma.reciter.findMany({
    where: withRecitations ? { tracks: { some: { publishedAt: { not: null } } } } : undefined,
    orderBy: { name: "asc" },
    include: { _count: { select: { tracks: { where: { publishedAt: { not: null } } } } } },
  });

  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    bio: r.bio,
    photoUrl: r.photoUrl,
    trackCount: r._count.tracks,
  }));
}

export async function getReciter(id: string) {
  return prisma.reciter.findUnique({ where: { id } });
}

/**
 * Every recitation a reciter holds, drafts included, for what deleting them
 * takes. The page lists published ones only, so the delete sheet counting
 * those said "all 9" over a delete that removed 12.
 */
export async function getReciterDeleteCount(
  reciterId: string,
): Promise<{ total: number; drafts: number }> {
  const [total, drafts] = await Promise.all([
    prisma.track.count({ where: { reciterId } }),
    prisma.track.count({ where: { reciterId, publishedAt: null } }),
  ]);
  return { total, drafts };
}

export async function getReciterTracks(reciterId: string): Promise<PlayerTrack[]> {
  const rows = await prisma.track.findMany({
    where: { reciterId, ...publishedWhere() },
    include: await trackInclude(),
    omit: TRACK_OMIT,
    orderBy: [...TRACK_ORDER],
  });
  return rows.map(toPlayerTrack);
}

/**
 * How many recitations the library holds of each surah, for the Browse grid
 * on Search: index 0 is Al-Fatihah. A surah nobody has recorded reads 0 and
 * is still listed — the grid is the Qur'an's order, not the library's.
 */
export async function getSurahCounts(): Promise<number[]> {
  const rows = await prisma.track.groupBy({
    by: ["surahNumber"],
    where: { ...publishedWhere(), surahNumber: { not: null } },
    _count: { _all: true },
  });
  const counts = Array.from({ length: 114 }, () => 0);
  for (const r of rows) {
    if (r.surahNumber && r.surahNumber >= 1 && r.surahNumber <= 114) {
      counts[r.surahNumber - 1] = r._count._all;
    }
  }
  return counts;
}

/**
 * Every recitation of one surah, whole ones first: someone choosing between
 * reciters for Al-Kahf wants the complete recordings before a clip of ayat
 * 1-10. Then by reciter, and excerpts in the order of their ayat.
 */
export async function getSurahTracks(surahNumber: number): Promise<PlayerTrack[]> {
  const rows = await prisma.track.findMany({
    where: { surahNumber, ...publishedWhere() },
    include: await trackInclude(),
    omit: TRACK_OMIT,
  });
  const whole = (r: (typeof rows)[number]) => isWholeSurah(surahNumber, r.ayahStart, r.ayahEnd);
  rows.sort(
    (a, b) =>
      Number(whole(b)) - Number(whole(a)) ||
      a.reciter.name.localeCompare(b.reciter.name) ||
      (a.ayahStart ?? 0) - (b.ayahStart ?? 0),
  );
  return rows.map(toPlayerTrack);
}

export async function getRecentTracks(limit = 12): Promise<PlayerTrack[]> {
  const rows = await prisma.track.findMany({
    where: publishedWhere(),
    include: await trackInclude(),
    omit: TRACK_OMIT,
    // By when it went into the library, the same clock as its "New"
    // (lib/new-track.ts): an import waits as a draft, sometimes for days,
    // and by createdAt it arrived already below older recitations.
    orderBy: [{ publishedAt: "desc" }, { createdAt: "desc" }],
    take: limit,
  });
  return rows.map(toPlayerTrack);
}

export async function getFavorites(): Promise<PlayerTrack[]> {
  const { accountId } = await currentAccount();
  const rows = await prisma.track.findMany({
    where: { favorites: { some: { accountId } }, ...publishedWhere() },
    include: trackIncludeFor(accountId),
    omit: TRACK_OMIT,
    orderBy: [...TRACK_ORDER],
  });
  return rows.map(toPlayerTrack);
}

/** The most recitations one search hands back. The screen shows a handful. */
const MAX_SEARCH_TRACKS = 150;

/**
 * How long Search keeps what it matches against in memory: the library's
 * index, its reciters and the per-surah counts.
 *
 * Search asks on every pause in typing, and until Nov 27 2026 each ask read
 * all 1,142 tracks from Neon before matching a letter: 116-430ms for that
 * read alone against production (Neon is ~44ms a round trip away), then a
 * second read for the matched rows, so the live search answered in
 * 400-600ms where the same code against a local database took 20. None of
 * what is kept here is anyone's own — no hearts, no resume points; those are
 * still read per search through `trackInclude`, for the matched rows only.
 *
 * A minute is how long a recitation just published can be missing from
 * Search (it shows on every other screen at once). Shorter buys little: a
 * person types a search in well under a minute, so most of the win is
 * between keystrokes of one search. Kept per process, which on the VM is the
 * one Next server.
 */
const SEARCH_MEMORY_MS = 60_000;

function rememberFor<T>(ms: number, load: () => Promise<T>): () => Promise<T> {
  let kept: { at: number; value: Promise<T> } | null = null;
  return () => {
    if (kept && Date.now() - kept.at < ms) return kept.value;
    const value = load();
    kept = { at: Date.now(), value };
    // A failed read is not kept: the next search asks again.
    value.catch(() => {
      if (kept?.value === value) kept = null;
    });
    return value;
  };
}

/** Every published track, named the way the matcher reads names. */
const searchIndex = rememberFor(SEARCH_MEMORY_MS, async () => {
  const rows = await prisma.track.findMany({
    where: publishedWhere(),
    select: {
      id: true,
      title: true,
      surahName: true,
      surahNumber: true,
      playCount: true,
      lastPlayedAt: true,
      reciter: { select: { name: true } },
    },
  });
  // Named once per load rather than once per keystroke: on the VM's quarter
  // of a CPU this is the part of a search that isn't waiting on Neon.
  return rows.map((t) => ({
    t,
    names: {
      surah: nameOf(t.surahName ?? ""),
      surahArabic: t.surahNumber ? nameOf(SURAH_NAMES_ARABIC[t.surahNumber - 1] ?? "") : undefined,
      surahAlso: surahAlsoKnownAs(t.surahNumber).map(nameOf),
      title: nameOf(t.title),
      reciter: nameOf(t.reciter.name),
      reciterAlso: reciterAlsoKnownAs(t.reciter.name).map(nameOf),
      surahNumber: t.surahNumber,
    },
  }));
});

const searchReciterRows = rememberFor(SEARCH_MEMORY_MS, () =>
  prisma.reciter.findMany({
    orderBy: { name: "asc" },
    include: { _count: { select: { tracks: { where: { publishedAt: { not: null } } } } } },
  }),
);

const searchSurahCounts = rememberFor(SEARCH_MEMORY_MS, () => getSurahCounts());

/**
 * Recitations matching what was typed, best first.
 *
 * Matched in memory against a light index of the whole library rather than
 * with `contains` in the database — see lib/search-match.ts for why: "al kahf"
 * has to find "Al-Kahf", and no `ILIKE` reads a space as a hyphen. The library
 * is about a thousand rows of four short columns, so the index is one cheap
 * query and the full rows are then fetched only for what matched.
 *
 * Order is how well it matched, then **how much you have listened to it**.
 * That second key is the point: a surah name matches one recitation per
 * reciter and a reciter's name matches all 114 of theirs, so within a search
 * nearly everything ties on the match itself, and the recitation you actually
 * play is the one worth having at the top of a list nobody wants to scroll.
 * Surah order settles what is left, so a reciter never played still reads
 * 1, 2, 3.
 */
export async function searchTracks(query: string): Promise<PlayerTrack[]> {
  const juz = juzSurahs(query);
  if (juz) {
    const rows = await prisma.track.findMany({
      where: { ...publishedWhere(), surahNumber: { gte: juz[0], lte: juz[1] } },
      include: await trackInclude(),
      omit: TRACK_OMIT,
      orderBy: [{ surahNumber: "asc" }, { playCount: "desc" }],
      take: MAX_SEARCH_TRACKS,
    });
    return rows.map(toPlayerTrack);
  }

  const tokens = queryTokens(query);
  if (tokens.length === 0) return [];

  // The per-person part of the rows is read below, for the matches only; it
  // starts now so it isn't waiting behind the matching.
  const [index, include] = await Promise.all([searchIndex(), trackInclude()]);

  const scored = index
    .map(({ t, names }) => ({ t, score: scoreTrack(tokens, names) }))
    .filter((r) => r.score > 0);
  const best = Math.max(0, ...scored.map((r) => r.score));
  const ranked = scored
    .filter((r) => worthShowing(r.score, best, tokens.length))
    .sort(
      (a, b) =>
        b.score - a.score ||
        b.t.playCount - a.t.playCount ||
        (b.t.lastPlayedAt?.getTime() ?? 0) - (a.t.lastPlayedAt?.getTime() ?? 0) ||
        (a.t.surahNumber ?? 999) - (b.t.surahNumber ?? 999) ||
        a.t.reciter.name.localeCompare(b.t.reciter.name),
    )
    .slice(0, MAX_SEARCH_TRACKS);

  if (ranked.length === 0) return [];

  const rows = await prisma.track.findMany({
    // Published asked again: the index may be a minute old, and one taken
    // back to a draft (or deleted) in that minute must not come back here.
    where: { id: { in: ranked.map((r) => r.t.id) }, ...publishedWhere() },
    include,
    omit: TRACK_OMIT,
  });
  const byId = new Map(rows.map((row) => [row.id, row]));

  return ranked.flatMap((r) => {
    const row = byId.get(r.t.id);
    return row ? [toPlayerTrack(row)] : [];
  });
}

/**
 * Surahs whose name or number matches a search, for Search's "Surahs" chip
 * and its top-result card. The same scoring as searchTracks — every typed
 * word must land on the surah, its Arabic name or its number — so "maher
 * kahf" matches no surah (Maher isn't part of one) and lands on Maher's
 * Al-Kahf among the recitations instead. A juz query names surahs only
 * through its recitations, so it matches none here. Only surahs with
 * something to play.
 */
export async function searchSurahs(query: string): Promise<SurahMatch[]> {
  if (juzSurahs(query)) return [];
  const tokens = queryTokens(query);
  if (tokens.length === 0) return [];
  const scored = SURAH_NAMES.map((name, i) => ({
    number: i + 1,
    name,
    arabic: SURAH_NAMES_ARABIC[i] ?? "",
    score: scoreTrack(tokens, {
      surah: nameOf(name),
      surahArabic: nameOf(SURAH_NAMES_ARABIC[i] ?? ""),
      surahAlso: surahAlsoKnownAs(i + 1).map(nameOf),
      title: nameOf(name),
      reciter: nameOf(""),
      surahNumber: i + 1,
    }),
  })).filter((s) => s.score > 0);
  if (scored.length === 0) return [];
  const best = Math.max(...scored.map((s) => s.score));
  const counts = await searchSurahCounts();
  return scored
    .filter((s) => worthShowing(s.score, best, tokens.length) && (counts[s.number - 1] ?? 0) > 0)
    .sort((a, b) => b.score - a.score || a.number - b.number)
    .slice(0, 10)
    .map(({ number, name, arabic }) => ({ number, name, arabic, count: counts[number - 1] ?? 0 }));
}

/**
 * The ayah a search asks for and the recitations that can open on it.
 *
 * Asked per typing pause, and a timeline is 11 KB and up (Neon's 5 GB a
 * month has run out once), so the database hands back this one ayah's
 * timings, never the timeline. Refused exactly where Follow along would be:
 * whisper's times, a timeline measured for another surah, one that reads
 * along badly. No start known means not listed.
 */
export async function searchVerse(query: string): Promise<VerseMatch | null> {
  const verse = parseVerse(query);
  if (!verse) return null;

  const [found, include] = await Promise.all([
    prisma.$queryRaw<{ id: string; reciter: string; editMap: unknown; durationSeconds: number; timeline: unknown }[]>`
      SELECT t.id, r.name AS reciter, t."editMap", t."durationSeconds",
        jsonb_build_object(
          'version', a->'version', 'method', a->'method', 'surahNumber', a->'surahNumber',
          'readAlong', a->'readAlong', 'breaksCheck', a->'breaksCheck',
          'timings', jsonb_path_query_array(a, '$.timings[*] ? (@.ayah == $n || (@.ayah == 0 && $n == 1))', jsonb_build_object('n', ${verse.ayah}::int)),
          'passes', jsonb_path_query_array(a, '$.passes[*] ? (@.ayah == $n)', jsonb_build_object('n', ${verse.ayah}::int))
        ) AS timeline
      FROM "Track" t
      JOIN "Reciter" r ON r.id = t."reciterId"
      CROSS JOIN LATERAL (SELECT t."ayahTimings"::jsonb AS a) x
      WHERE t."publishedAt" IS NOT NULL AND t."surahNumber" = ${verse.surah} AND t."ayahTimings" IS NOT NULL`,
    trackInclude(),
  ]);

  const starts = new Map<string, number>();
  for (const row of found) {
    if (
      verse.reciter.length > 0 &&
      !scoreName(verse.reciter, nameOf(row.reciter), reciterAlsoKnownAs(row.reciter).map(nameOf))
    ) continue;
    const timeline = parseAyahTimeline(row.timeline);
    if (!timeline || timeline.surahNumber !== verse.surah) continue;
    if (!MEASURED_METHODS.includes(timeline.method) || !followAlongOffered(timeline)) continue;
    const at = ayahStart(timeline, row, verse.ayah);
    if (at !== null) starts.set(row.id, at);
  }
  if (starts.size === 0) return null;

  const rows = await prisma.track.findMany({
    where: { id: { in: [...starts.keys()] }, ...publishedWhere() },
    include,
    omit: TRACK_OMIT,
    // The order searchTracks settles ties in.
    orderBy: [{ playCount: "desc" }, { lastPlayedAt: { sort: "desc", nulls: "last" } }, { reciter: { name: "asc" } }],
  });
  if (rows.length === 0) return null;
  return {
    surah: verse.surah,
    ayah: verse.ayah,
    name: SURAH_NAMES[verse.surah - 1],
    tracks: rows.map(toPlayerTrack),
    starts: Object.fromEntries(starts),
  };
}

export async function searchReciters(query: string): Promise<ReciterSummary[]> {
  const tokens = queryTokens(query);
  if (tokens.length === 0) return [];

  const rows = await searchReciterRows();

  const scored = rows
    .map((r) => ({ r, score: scoreName(tokens, nameOf(r.name), reciterAlsoKnownAs(r.name).map(nameOf)) }))
    // Nobody with nothing to play: see getReciters' withRecitations.
    .filter((x) => x.score > 0 && x.r._count.tracks > 0);
  const best = Math.max(0, ...scored.map((x) => x.score));
  return scored
    .filter((x) => worthShowing(x.score, best, tokens.length))
    .sort((a, b) => b.score - a.score)
    .slice(0, 20)
    .map(({ r }) => ({
      id: r.id,
      name: r.name,
      bio: r.bio,
      photoUrl: r.photoUrl,
      trackCount: r._count.tracks,
    }));
}

/**
 * Specific tracks by id, for re-reading a list the phone already holds — see
 * lib/recent-searches.ts. Published only and by id, so a stored snapshot of a
 * track that has since been deleted or unpublished comes back absent, which is
 * how it leaves the list.
 */
export async function getTracksByIds(
  ids: string[],
  { includeDrafts = false }: { includeDrafts?: boolean } = {},
): Promise<PlayerTrack[]> {
  if (ids.length === 0) return [];

  const rows = await prisma.track.findMany({
    where: { id: { in: ids }, ...(includeDrafts ? {} : publishedWhere()) },
    include: await trackInclude(),
    omit: TRACK_OMIT,
  });
  return rows.map(toPlayerTrack);
}

/**
 * Tracks by audio address, for Library's Downloaded: the phone's saved files
 * are keyed by address, and a download made before their details were kept
 * beside them has only that. Matched both as given and as this site's
 * /api/files/ path, since older tracks store that and newer ones a full R2
 * address.
 */
export async function getTracksByAudioUrls(urls: string[]): Promise<PlayerTrack[]> {
  if (urls.length === 0) return [];
  const forms = new Set<string>();
  for (const u of urls) {
    forms.add(u);
    try {
      // By path, not by origin: behind the proxy this server sees its own
      // address, not the one the phone saved the file under.
      const parsed = new URL(u);
      if (parsed.pathname.startsWith("/api/files/")) forms.add(parsed.pathname + parsed.search);
    } catch {
      // Not a URL: matched as given only.
    }
  }
  const rows = await prisma.track.findMany({
    where: { audioUrl: { in: [...forms] }, ...publishedWhere() },
    include: await trackInclude(),
    omit: TRACK_OMIT,
  });
  return rows.map(toPlayerTrack);
}

/** The reciter half of getTracksByIds. */
export async function getRecitersByIds(ids: string[]): Promise<ReciterSummary[]> {
  if (ids.length === 0) return [];

  const rows = await prisma.reciter.findMany({
    // Only reciters with something to play: recents hydrate through here, and
    // a profile kept for its photo (4fe01dd) or with only drafts opened onto
    // an empty page from the search screen.
    where: { id: { in: ids }, tracks: { some: { publishedAt: { not: null } } } },
    include: { _count: { select: { tracks: { where: { publishedAt: { not: null } } } } } },
  });

  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    bio: r.bio,
    photoUrl: r.photoUrl,
    trackCount: r._count.tracks,
  }));
}

/** Below this it's a false start, not something worth resuming. */
const MIN_RESUME_SECONDS = 30;
/** Past this fraction it's effectively finished. */
const NEARLY_FINISHED = 0.95;
/**
 * Or with this little left, whatever the fraction.
 *
 * 5% of a long surah is minutes, but of a short one it's the closing seconds:
 * Al-Qalam (6:47) was offered back on Home with "0:25 left" — 94% heard, and
 * the rest the last ayah's tail and the silence after it. Only once most of
 * it was heard, though: half of a one-minute clip also leaves thirty seconds,
 * and that one really is unfinished.
 */
const FINISHED_WITHIN_SECONDS = 30;
const FINISHED_WITHIN_APPLIES_FROM = 0.85;
/**
 * And with this little left, finished whatever else is true. A 48-second
 * Al-Fatihah stopped at 0:40 is 84% heard — under the bar above — and was the
 * hero of Home as "0:08 left": resuming it plays the aameen. Nothing a
 * recitation can still say fits in ten seconds that's worth a card.
 */
const FINISHED_ANYWAY_WITHIN_SECONDS = 10;

/**
 * Recitations left partway through, most recent first.
 *
 * The "not nearly finished" test compares two columns, which Prisma can't
 * express in `where`, so this over-fetches and filters in memory. The row count
 * is tiny — only tracks with a saved position qualify at all.
 */
export async function getContinueListening(limit = 6): Promise<PlayerTrack[]> {
  const { accountId } = await currentAccount();
  const states = await prisma.trackState.findMany({
    where: {
      accountId,
      resumePositionSeconds: { gte: MIN_RESUME_SECONDS },
      track: publishedWhere(),
    },
    orderBy: { lastPlayedAt: "desc" },
    take: limit * 4,
    include: { track: { include: trackIncludeFor(accountId), omit: TRACK_OMIT } },
  });
  const rows = states.map((s) => s.track);

  return rows
    .filter((r) => !isFinishedAt(r.trackStates[0]?.resumePositionSeconds ?? 0, r.durationSeconds))
    .slice(0, limit)
    .map(toPlayerTrack);
}

/**
 * The listener's last recitation of this reciter, for the reciter page's Up
 * next (lib/reciter-place.ts). Their own row only. `null` position means it
 * ended; a "start" writes 0 since Dec 12 2026, so a row with only a start is
 * told apart from one heard to the end (older such rows read as finished).
 */
export async function getReciterLastPlayed(reciterId: string): Promise<LastPlayed | null> {
  const { accountId } = await currentAccount();
  const row = await prisma.trackState.findFirst({
    where: { accountId, track: { reciterId, ...publishedWhere() } },
    orderBy: { lastPlayedAt: "desc" },
    select: { trackId: true, resumePositionSeconds: true, track: { select: { durationSeconds: true } } },
  });
  if (!row) return null;
  const at = row.resumePositionSeconds;
  const finished = at === null || isFinishedAt(at, row.track.durationSeconds);
  return { trackId: row.trackId, finished, atSeconds: finished ? 0 : at };
}

/** Whether a recitation stopped `at` seconds in counts as heard to the end. */
function isFinishedAt(at: number, durationSeconds: number): boolean {
  // Duration 0 means unknown, so there's no percentage to judge by.
  if (!durationSeconds) return false;
  const heard = at / durationSeconds;
  return (
    durationSeconds - at <= FINISHED_ANYWAY_WITHIN_SECONDS ||
    heard >= NEARLY_FINISHED ||
    (heard >= FINISHED_WITHIN_APPLIES_FROM && durationSeconds - at <= FINISHED_WITHIN_SECONDS)
  );
}


/**
 * Anything awaiting confirmation: never published, no surah at all, or a
 * low-confidence guess. Built fresh each call — Prisma's filter types are
 * mutable, so a shared `as const` object won't type-check.
 */
function needsReviewWhere() {
  return {
    OR: [{ publishedAt: null }, { surahNumber: null }, { needsReview: true }],
    // A reciter the owner took off (Reciter.hiddenAt) is unpublished on
    // purpose: 114 of those would bury the real guesses.
    reciter: { hiddenAt: null },
  };
}

/**
 * The library, as opposed to everything stored.
 *
 * A queued import is created as a draft and stays out of every browse surface
 * until someone confirms its labels, so this belongs on **every** query that
 * lists tracks for reading — home, search, favourites, a reciter's page,
 * continue-listening, coverage. The one deliberate exception is
 * needsReviewWhere above, which exists to find exactly what this hides.
 *
 * Missing it somewhere is the failure this whole change is meant to prevent:
 * a wrong label reaching a browse surface. `pnpm test:drafts` walks the
 * exported queries with a draft in the database and fails if any returns it.
 */
function publishedWhere() {
  return { publishedAt: { not: null } };
}

/**
 * Imports that need a human to confirm the surah.
 *
 * Two cases share this queue: nothing was identified at all, and detection
 * produced a guess it wasn't confident enough to apply. Both are surfaced
 * rather than left to sit — an untagged recitation is invisible to search by
 * surah and never counts towards coverage, and an unconfirmed guess could be
 * wrong.
 */
export async function getTracksNeedingReview(limit = 50): Promise<PlayerTrack[]> {
  const rows = await prisma.track.findMany({
    where: needsReviewWhere(),
    include: await trackInclude(),
    omit: TRACK_OMIT,
    orderBy: { createdAt: "desc" },
    take: limit,
  });
  return rows.map(toPlayerTrack);
}

export async function countTracksNeedingReview(): Promise<number> {
  return prisma.track.count({ where: needsReviewWhere() });
}

/**
 * The zone the signed-in account's days are counted in (lib/day-zone.ts),
 * or the phone's own from its cookie before the account has one. Undefined
 * outside a request (a script). Once per request.
 */
export const currentDayZone = cache(async (): Promise<string | undefined> => {
  let phone: string | undefined;
  try {
    phone = (await cookies()).get(TIME_ZONE_COOKIE)?.value;
  } catch {
    return undefined;
  }
  const { accountId } = await currentAccount();
  return (await accountZone(accountId)) ?? phone;
});

/**
 * The current calendar month on the phone's clock, as the YYYY-MM prefix
 * ReciterListenDay rows are keyed by. The server runs in UTC, which is a
 * different month for hours at every month's end — see
 * components/time-zone-cookie.tsx. Falls back to the server's clock outside a
 * request or before the phone has said where it is.
 */
async function currentMonthPrefix(): Promise<string> {
  const zone = await currentDayZone();
  return (dateKeyIn(zone) ?? localDateKey()).slice(0, 7);
}

/**
 * Home's streak, drawn with the page rather than fetched after it. It was a
 * client fetch alone, so on every open the rest of Home arrived painted and
 * the streak line sat blank until a second round trip came back — the one
 * piece of the screen that visibly loaded late. The phone's date comes from
 * the time-zone cookie; before the phone has set one (the very first open)
 * this answers null and the card fetches as it always did. Either way
 * `useStreak` re-reads on mount, so a page served from cache corrects itself.
 */
export async function getHomeStreak(): Promise<StreakView | null> {
  const zone = await currentDayZone();
  const today = dateKeyIn(zone);
  if (!today) return null;
  const { accountId } = await currentAccount();
  return getStreak(accountId, today);
}

/**
 * The account screen's streak, record and month, drawn with the page the
 * way Home's streak is (getHomeStreak): null before the phone has set its
 * time-zone cookie, and the card fetches it then.
 */
export async function getAccountStreak(): Promise<ProfileStreak | null> {
  const zone = await currentDayZone();
  const today = dateKeyIn(zone);
  if (!today) return null;
  const { accountId } = await currentAccount();
  return getProfileStreak(accountId, today, zone);
}

/**
 * How many recitations this account last played today, on the phone's
 * calendar: the account screen's History line ("3 today"). The same rows
 * the History screen groups by day (getListeningHistory), counted, so the
 * line and the screen's Today agree. Null before the phone has set its
 * time-zone cookie, and the line then shows no count rather than a guess.
 */
export async function getPlayedTodayCount(): Promise<number | null> {
  const zone = await currentDayZone();
  const today = dateKeyIn(zone);
  if (!today) return null;
  const { accountId } = await currentAccount();
  // A day is at most 26 hours from any zone's midnight; read that far back
  // and keep the ones that fall on today's date there.
  const since = new Date(Date.now() - 26 * 60 * 60 * 1000);
  const states = await prisma.trackState.findMany({
    where: { accountId, lastPlayedAt: { gte: since }, track: publishedWhere() },
    select: { lastPlayedAt: true },
  });
  return states.filter((s) => dateKeyIn(zone, s.lastPlayedAt!) === today).length;
}

/** Home's circle rows: every circle this account is in, ranked for its today. */
export async function getHomeCircles(): Promise<CircleSummary[]> {
  try {
    await cookies();
  } catch {
    return [];
  }
  const { accountId } = await currentAccount();
  // The circles' own day, Central for everyone (lib/circle-day.ts).
  return getMyCircles(accountId, circleToday());
}

/**
 * True until this account has played anything at all — no recitation started
 * and no listening day, which a Discover passage writes too. What Home's
 * first play hangs on (components/home-play.tsx, `start`). Not the same question
 * as Home's `isNew`, which is about having nothing to *show*: an account that
 * heard one recitation to the end has nothing to resume and has still been
 * welcomed.
 */
export async function getHasNeverListened(): Promise<boolean> {
  const { accountId } = await currentAccount();
  const [state, day] = await Promise.all([
    prisma.trackState.findFirst({ where: { accountId }, select: { trackId: true } }),
    prisma.listenDay.findFirst({ where: { accountId }, select: { date: true } }),
  ]);
  return !state && !day;
}

/** Minutes you've listened to this reciter so far this month. */
export async function getReciterMinutesThisMonth(reciterId: string): Promise<number> {
  const { accountId } = await currentAccount();
  const { _sum } = await prisma.reciterListenDay.aggregate({
    where: { accountId, reciterId, date: { startsWith: await currentMonthPrefix() } },
    _sum: { secondsListened: true },
  });
  return Math.round((_sum.secondsListened ?? 0) / 60);
}

export type MostListenedReciter = ReciterSummary & { minutesListened: number };

/**
 * Reciters ranked by how many minutes you've listened to them: this month,
 * or `"all"` for every day on record, which is the other side of the switch
 * in Home's Most listened sheet (components/most-listened-sheet.tsx). The
 * signed-in account's own rows either way.
 */
export async function getMostListenedReciters(
  limit = 4,
  span: "month" | "all" = "month",
): Promise<MostListenedReciter[]> {
  const { accountId } = await currentAccount();
  const grouped = await prisma.reciterListenDay.groupBy({
    by: ["reciterId"],
    where: span === "all" ? { accountId } : { accountId, date: { startsWith: await currentMonthPrefix() } },
    _sum: { secondsListened: true },
    orderBy: { _sum: { secondsListened: "desc" } },
    take: limit,
  });

  if (grouped.length === 0) return [];

  const reciters = await prisma.reciter.findMany({
    where: { id: { in: grouped.map((g) => g.reciterId) } },
    include: { _count: { select: { tracks: { where: { publishedAt: { not: null } } } } } },
  });
  const byId = new Map(reciters.map((r) => [r.id, r]));

  return grouped.flatMap((g) => {
    const reciter = byId.get(g.reciterId);
    // Under a minute rounds to "0 min", which in a ranked list reads as a
    // bug — Hani Arrifai at #3 with "0 min" on Home and the account page.
    // A reciter has to have been listened to for a minute to be ranked.
    if (!reciter || (g._sum.secondsListened ?? 0) < 60) return [];
    return [
      {
        id: reciter.id,
        name: reciter.name,
        bio: reciter.bio,
        photoUrl: reciter.photoUrl,
        trackCount: reciter._count.tracks,
        minutesListened: Math.round((g._sum.secondsListened ?? 0) / 60),
      },
    ];
  });
}

/**
 * The recitations this person played most, all-time: what the timings page
 * offers to mark, and whether Home treats them as new. Home's On repeat is
 * this month's instead (`getOnRepeatTracks`).
 *
 * All-time because that is what is recorded: TrackState.playCount is a running
 * total with no per-month split, so this can't honestly be "this month" the
 * way Spotify's is, and the screen says "Since" the first listening day.
 * Their own count, not Track.playCount, which is everyone's.
 */
export async function getMostPlayedTracks(limit = 5): Promise<PlayerTrack[]> {
  const { accountId } = await currentAccount();
  const states = await prisma.trackState.findMany({
    where: { accountId, playCount: { gt: 0 }, track: publishedWhere() },
    orderBy: [{ playCount: "desc" }, { lastPlayedAt: "desc" }],
    take: limit,
    include: { track: { include: trackIncludeFor(accountId), omit: TRACK_OMIT } },
  });
  return states.map((s) => toPlayerTrack(s.track));
}

/**
 * Home's On repeat and its See all: this month's plays and last month's fading out, topped up from
 * what was played lately (lib/on-repeat.ts). The month is the phone's, off
 * the time-zone cookie as the streak reads it; before a phone has set one,
 * the server's.
 */
export async function getOnRepeatTracks(limit = 10): Promise<PlayerTrack[]> {
  const { accountId } = await currentAccount();
  const zone = await currentDayZone();
  const today = dateKeyIn(zone) ?? localDateKey();
  const since = new Date(Date.now() - RECENT_DAYS * 86_400_000);
  const [monthRows, states] = await Promise.all([
    prisma.trackListenMonth.findMany({
      where: { accountId, month: { in: onRepeatMonths(today) }, track: publishedWhere() },
      select: { trackId: true, month: true, plays: true },
    }),
    // Both what this month's rows need for ties and the top-up: anything
    // this month was played this month, so the last 31 days hold it all.
    prisma.trackState.findMany({
      where: { accountId, playCount: { gt: 0 }, lastPlayedAt: { gte: new Date(since.getTime() - 86_400_000) }, track: publishedWhere() },
      select: { trackId: true, playCount: true, lastPlayedAt: true },
    }),
  ]);
  const ids = onRepeatOrder(monthRows, states, limit, today);
  if (ids.length === 0) return [];
  const tracks = await prisma.track.findMany({
    where: { id: { in: ids } },
    include: trackIncludeFor(accountId),
    omit: TRACK_OMIT,
  });
  const byId = new Map(tracks.map((t) => [t.id, t]));
  return ids.flatMap((id) => {
    const t = byId.get(id);
    return t ? [toPlayerTrack(t)] : [];
  });
}


export type CoverageEntry = {
  trackId: string;
  title: string;
  surahNumber: number | null;
  surahName: string | null;
  ayahStart: number | null;
  ayahEnd: number | null;
  importedAt: Date;
};

export type ReciterCoverage = {
  entries: CoverageEntry[];
  /** Distinct surahs with at least one recitation. */
  surahsCovered: number;
  /** Entries carrying an explicit ayah range rather than a whole surah. */
  partialCount: number;
  /** Entries with no surah identified at all — candidates for retagging. */
  untaggedCount: number;
};

/**
 * What's been imported for a reciter, oldest first — the running record of
 * coverage over time.
 *
 * Derived from the tracks themselves rather than kept in a second table: a
 * separate log would need writing on every import and delete, and would drift
 * out of sync the moment either path missed an update.
 */
export async function getReciterCoverage(
  reciterId: string,
): Promise<ReciterCoverage> {
  const rows = await prisma.track.findMany({
    // Coverage counts what's in the library. A draft's surah is exactly the
    // unconfirmed guess this change exists to distrust, so counting it would
    // credit the reciter with a surah that may turn out to be a different one.
    where: { reciterId, ...publishedWhere() },
    select: {
      id: true,
      title: true,
      surahNumber: true,
      surahName: true,
      ayahStart: true,
      ayahEnd: true,
      createdAt: true,
    },
    orderBy: { createdAt: "asc" },
  });

  const entries: CoverageEntry[] = rows.map((r) => ({
    trackId: r.id,
    title: r.title,
    surahNumber: r.surahNumber,
    surahName: r.surahName,
    ayahStart: r.ayahStart,
    ayahEnd: r.ayahEnd,
    importedAt: r.createdAt,
  }));

  return {
    entries,
    surahsCovered: new Set(
      entries.map((e) => e.surahNumber).filter((n): n is number => n !== null),
    ).size,
    partialCount: entries.filter((e) => e.ayahStart !== null).length,
    untaggedCount: entries.filter((e) => e.surahNumber === null).length,
  };
}

export async function getPlaylists() {
  const { accountId } = await currentAccount();
  const rows = await prisma.playlist.findMany({
    where: { accountId },
    orderBy: { createdAt: "desc" },
    include: {
      // Published only, like everything a browse screen shows: a draft added
      // from "Waiting for you" is a guessed label, and testers see playlists.
      _count: { select: { tracks: { where: { track: { publishedAt: { not: null } } } } } },
      // The first track's picture, for the tile in Library — the same choice
      // the playlist's own page makes (cover, else reciter photo), so the two
      // never disagree. One row per playlist, not the whole list.
      tracks: {
        where: { track: { publishedAt: { not: null } } },
        orderBy: { position: "asc" },
        // Enough to find four different pictures for Library's cover.
        take: 12,
        select: {
          track: { select: { coverUrl: true, surahNumber: true, reciter: { select: { photoUrl: true } } } },
        },
      },
    },
  });
  return rows.map(({ tracks, ...p }) => ({
    ...p,
    coverUrl: tracks[0] ? (tracks[0].track.coverUrl ?? tracks[0].track.reciter.photoUrl) : null,
    covers: [
      ...new Set(
        tracks.flatMap(({ track }) => {
          const url = trackArtUrl({ coverUrl: track.coverUrl, reciterPhotoUrl: track.reciter.photoUrl, surahNumber: track.surahNumber });
          return url ? [url] : [];
        }),
      ),
    ].slice(0, 4),
  }));
}

export async function getPlaylist(id: string) {
  const { accountId } = await currentAccount();
  // Someone else's playlist reads as one that doesn't exist.
  const playlist = await prisma.playlist.findFirst({
    where: { id, accountId },
    include: {
      // A draft stays in the playlist and appears once it's published; until
      // then it's a guessed label, which no browse screen shows (and testers
      // can open playlists). The reorder route keeps unlisted ones in place.
      tracks: {
        where: { track: { publishedAt: { not: null } } },
        orderBy: { position: "asc" },
        include: { track: { include: trackIncludeFor(accountId), omit: TRACK_OMIT } },
      },
    },
  });
  if (!playlist) return null;

  return {
    id: playlist.id,
    name: playlist.name,
    createdAt: playlist.createdAt,
    tracks: playlist.tracks.map((pt) => toPlayerTrack(pt.track)),
  };
}

/**
 * The phone's clock while it is Jumu'ah there (maghrib to maghrib, by the
 * sunset where its zone is; lib/home-shelves.ts), else null. `at` overrides
 * it in development only, as "thu-21".
 */
async function jumuahClock(at?: string) {
  let zone: string | undefined;
  try {
    zone = (await cookies()).get(TIME_ZONE_COOKIE)?.value;
  } catch {
    return null;
  }
  const read = devClock(at) ?? clockIn(zone);
  const today = dateKeyIn(zone);
  if (!read || !today) return null;
  const clock = { weekday: read.weekday, minutes: read.minutes, sunset: sunsetMinutes(zone, today) };
  return kahfIsDue(clock) ? clock : null;
}

/** Whether it is Jumu'ah on the phone's clock: the label on Al-Kahf's page. */
export async function getIsJumuah(at?: string): Promise<boolean> {
  return (await jumuahClock(at)) !== null;
}

/**
 * Whether Home offers Al-Kahf (the line in the night card,
 * components/home-play.tsx): it is Jumu'ah on the phone's clock
 * (lib/home-shelves.ts says when), there is a whole Al-Kahf to open, and none
 * has been heard to the end since Jumu'ah began. `at` overrides the clock in
 * development only, as "thu-21", so the line can be checked on any day.
 *
 * It returned recordings until Nov 27 2026: one for a card with a play
 * button (Nov 20), then one a reciter for a wheel (Nov 26). The owner turned
 * the wheel down ("too big", "too not intuitive") for a line that opens the
 * surah's own page, where every reciter already is — so all Home needs is
 * yes or no. Heard means finished: one you started and left keeps the line.
 */
export async function getKahfDue(at?: string): Promise<boolean> {
  const clock = await jumuahClock(at);
  if (!clock) return false;

  const { accountId } = await currentAccount();
  const since = new Date(Date.now() - minutesSinceJumuahBegan(clock) * 60_000);
  const [played, all] = await Promise.all([
    prisma.trackState.findMany({
      where: { accountId, lastPlayedAt: { gte: since }, track: { surahNumber: KAHF } },
      select: { resumePositionSeconds: true, track: { select: { durationSeconds: true, ayahStart: true, ayahEnd: true } } },
    }),
    getSurahTracks(KAHF),
  ]);
  // A finished recitation has its position cleared ("ended"), or was left
  // within sight of the end.
  const heard = played.some(
    (s) =>
      isWholeSurah(KAHF, s.track.ayahStart, s.track.ayahEnd) &&
      (s.resumePositionSeconds === null || isFinishedAt(s.resumePositionSeconds, s.track.durationSeconds)),
  );
  // Whole recitations only: Al-Kahf on Friday is the surah, not a clip of
  // its first ten ayat.
  return !heard && all.some((t) => isWholeSurah(KAHF, t.ayahStart, t.ayahEnd));
}

/** "thu-21" → Thursday 21:00, in development only; anything else is null. */
function devClock(at: string | undefined) {
  if (process.env.NODE_ENV !== "development" || !at) return null;
  const m = /^(sun|mon|tue|wed|thu|fri|sat)-(\d{1,2})$/.exec(at);
  if (!m) return null;
  return {
    weekday: ["sun", "mon", "tue", "wed", "thu", "fri", "sat"].indexOf(m[1]),
    minutes: Math.min(23, Number(m[2])) * 60,
  };
}

export type PopularReciter = ReciterSummary & { plays: number };

/**
 * Reciters ranked by plays across everyone — the owner and every tester —
 * for Home's "Popular in Layl". Track.playCount is already everyone's (the
 * owner's pick, Nov 2026), so this is a sum, not a new count. A reciter
 * nobody has played isn't ranked.
 */
export async function getPopularReciters(limit = 8): Promise<PopularReciter[]> {
  const grouped = await prisma.track.groupBy({
    by: ["reciterId"],
    where: { ...publishedWhere(), playCount: { gt: 0 } },
    _sum: { playCount: true },
    orderBy: { _sum: { playCount: "desc" } },
    take: limit,
  });
  if (grouped.length === 0) return [];
  const reciters = await prisma.reciter.findMany({
    where: { id: { in: grouped.map((g) => g.reciterId) } },
    include: { _count: { select: { tracks: { where: { publishedAt: { not: null } } } } } },
  });
  const byId = new Map(reciters.map((r) => [r.id, r]));
  return grouped.flatMap((g) => {
    const r = byId.get(g.reciterId);
    if (!r) return [];
    return [
      {
        id: r.id,
        name: r.name,
        bio: r.bio,
        photoUrl: r.photoUrl,
        trackCount: r._count.tracks,
        plays: g._sum.playCount ?? 0,
      },
    ];
  });
}

/** Whether the signed-in account follows a reciter, for their page's button. */
export async function isFollowing(reciterId: string): Promise<boolean> {
  const { accountId } = await currentAccount();
  const row = await prisma.reciterFollow.findUnique({
    where: { accountId_reciterId: { accountId, reciterId } },
    select: { reciterId: true },
  });
  return row !== null;
}


/**
 * Library's own things, as one list (Spotify's "Your Library", the owner's
 * pick, Nov 2026): this account's playlists and the reciters it follows.
 * Favorites and Downloaded are pinned by the page, not listed here.
 *
 * "Recents" is the last time each was touched: a playlist when something was
 * last added to it (or it was made), a reciter when you last played one of
 * theirs (or followed them) — so Library sorted by Recents is also "what I
 * was listening to", which is why it no longer needs its own Recently played.
 */
export async function getLibraryItems(): Promise<LibraryItem[]> {
  const { accountId } = await currentAccount();
  const [playlists, follows, recentPlays] = await Promise.all([
    getPlaylists(),
    prisma.reciterFollow.findMany({
      where: { accountId },
      include: {
        reciter: {
          include: { _count: { select: { tracks: { where: { publishedAt: { not: null } } } } } },
        },
      },
    }),
    // Enough recent plays to find when each followed reciter was last heard;
    // TrackState has one row per recitation, so this is a few hundred at most.
    prisma.trackState.findMany({
      where: { accountId, lastPlayedAt: { not: null } },
      orderBy: { lastPlayedAt: "desc" },
      take: 500,
      select: { lastPlayedAt: true, track: { select: { reciterId: true } } },
    }),
  ]);

  const lastAdded = playlists.length
    ? await prisma.playlistTrack.groupBy({
        by: ["playlistId"],
        where: { playlistId: { in: playlists.map((p) => p.id) } },
        _max: { addedAt: true },
      })
    : [];
  const addedAt = new Map(lastAdded.map((g) => [g.playlistId, g._max.addedAt?.getTime() ?? 0]));
  const heardAt = new Map<string, number>();
  for (const s of recentPlays) {
    if (!heardAt.has(s.track.reciterId)) heardAt.set(s.track.reciterId, s.lastPlayedAt!.getTime());
  }

  return [
    ...playlists.map((p) => ({
      kind: "playlist" as const,
      id: p.id,
      name: p.name,
      href: `/library/${p.id}`,
      imageUrl: p.coverUrl,
      covers: p.covers,
      count: p._count.tracks,
      recent: Math.max(p.createdAt.getTime(), addedAt.get(p.id) ?? 0),
    })),
    ...follows
      .filter((f) => f.reciter._count.tracks > 0)
      .map((f) => ({
        kind: "reciter" as const,
        id: f.reciter.id,
        name: f.reciter.name,
        href: `/reciter/${f.reciter.id}`,
        imageUrl: f.reciter.photoUrl,
        count: f.reciter._count.tracks,
        recent: Math.max(f.createdAt.getTime(), heardAt.get(f.reciter.id) ?? 0),
      })),
  ];
}

/** The reciters this account follows, for lists that put them first. */
export async function getFollowedReciterIds(): Promise<string[]> {
  const { accountId } = await currentAccount();
  const rows = await prisma.reciterFollow.findMany({ where: { accountId }, select: { reciterId: true } });
  return rows.map((r) => r.reciterId);
}

export type HistoryDay = { date: string; tracks: PlayerTrack[] };

/**
 * What this person played, newest first, grouped by the day they last played
 * each — the account screen's Recently played, Spotify's "Listening history".
 * TrackState keeps one row per recitation (when it was last played), not one
 * per play, so a recitation heard on three days shows once, on the latest.
 * Days are the phone's, from the tz cookie, so an evening isn't split at UTC
 * midnight.
 */
export async function getListeningHistory(limit = 100): Promise<HistoryDay[]> {
  const { accountId } = await currentAccount();
  const zone = await currentDayZone();
  const states = await prisma.trackState.findMany({
    where: { accountId, lastPlayedAt: { not: null }, track: publishedWhere() },
    orderBy: { lastPlayedAt: "desc" },
    take: limit,
    include: { track: { include: trackIncludeFor(accountId), omit: TRACK_OMIT } },
  });
  const days: HistoryDay[] = [];
  for (const s of states) {
    const date = dateKeyIn(zone ?? "UTC", s.lastPlayedAt!) ?? s.lastPlayedAt!.toISOString().slice(0, 10);
    const last = days[days.length - 1];
    if (last?.date === date) last.tracks.push(toPlayerTrack(s.track));
    else days.push({ date, tracks: [toPlayerTrack(s.track)] });
  }
  return days;
}

/**
 * The reciters this account cares about, most first: the ones it follows,
 * then the ones it listened to this month by minutes. For ordering a surah
 * page with your reciters at the top.
 */
export async function getMyReciterRank(): Promise<Map<string, number>> {
  const { accountId } = await currentAccount();
  const [follows, listened] = await Promise.all([
    prisma.reciterFollow.findMany({ where: { accountId }, orderBy: { createdAt: "asc" }, select: { reciterId: true } }),
    getMostListenedReciters(50),
  ]);
  const rank = new Map<string, number>();
  for (const f of follows) rank.set(f.reciterId, rank.size);
  for (const r of listened) if (!rank.has(r.id)) rank.set(r.id, rank.size);
  return rank;
}

/**
 * A reciter's most played recitations across everyone — the owner and every
 * tester — for the "Popular" five at the top of their page, as on an artist's
 * page in Spotify. Nothing unplayed is listed: a reciter nobody has played
 * yet has no Popular, rather than five surahs picked by surah number.
 */
export async function getPopularReciterTracks(reciterId: string, limit = 5): Promise<PlayerTrack[]> {
  const rows = await prisma.track.findMany({
    where: { reciterId, ...publishedWhere(), playCount: { gt: 0 } },
    include: await trackInclude(),
    omit: TRACK_OMIT,
    orderBy: [{ playCount: "desc" }, { surahNumber: "asc" }],
    take: limit,
  });
  return rows.map(toPlayerTrack);
}

/**
 * The most played recitations across everyone, for the top of a Home that
 * has nothing of its own yet (a new tester): Spotify leads newcomers with
 * what's popular (the owner's pick, Nov 2026). Unplayed ones aren't listed.
 */
export async function getPopularTracks(limit = 6): Promise<PlayerTrack[]> {
  const rows = await prisma.track.findMany({
    where: { ...publishedWhere(), playCount: { gt: 0 } },
    include: await trackInclude(),
    omit: TRACK_OMIT,
    orderBy: [{ playCount: "desc" }, { lastPlayedAt: "desc" }],
    // Over-fetched for the rule below.
    take: limit * 5,
  });
  // One per surah, its most played: a week of the owner checking timings on
  // Ash-Shu'ara put four of its recordings in the top six locally, and a
  // newcomer shown the same surah four times is shown less of the library.
  const seen = new Set<number>();
  return rows
    .filter((r) => r.surahNumber === null || (!seen.has(r.surahNumber) && seen.add(r.surahNumber)))
    .slice(0, limit)
    .map(toPlayerTrack);
}

/**
 * What a brand-new account's play pill starts with (components/home-play.tsx):
 * the most played of the reciters it just picked in first-open, one per
 * surah, then everyone's most played behind them. Asking which reciters
 * someone likes and then offering a different one was the walk's first
 * catch (Nov 22 2026). With nobody followed it is `getPopularTracks`.
 */
export async function getWelcomeTracks(limit = 6): Promise<PlayerTrack[]> {
  const { accountId } = await currentAccount();
  const [follows, popular] = await Promise.all([
    prisma.reciterFollow.findMany({ where: { accountId }, select: { reciterId: true } }),
    getPopularTracks(limit),
  ]);
  if (follows.length === 0) return popular;
  const rows = await prisma.track.findMany({
    where: { ...publishedWhere(), reciterId: { in: follows.map((f) => f.reciterId) } },
    include: await trackInclude(),
    omit: TRACK_OMIT,
    orderBy: [{ playCount: "desc" }, { lastPlayedAt: "desc" }, { createdAt: "desc" }],
    take: limit * 5,
  });
  const seen = new Set<number>();
  const theirs = rows
    .filter((r) => r.surahNumber === null || (!seen.has(r.surahNumber) && seen.add(r.surahNumber)))
    .slice(0, limit)
    .map(toPlayerTrack);
  const ids = new Set(theirs.map((t) => t.id));
  return [...theirs, ...popular.filter((t) => !ids.has(t.id))].slice(0, limit);
}
