import { artworkUrlFor, initialsArtworkUrlFor } from "@/lib/artwork-url";
import { juzSurahs, nameOf, queryTokens, scoreName, scoreTrack, worthShowing } from "@/lib/search-match";
import { SURAH_AYAH_COUNTS, SURAH_NAMES_ARABIC } from "@/lib/surahs";
import "server-only";
import { prisma } from "@/lib/prisma";
import { cookies } from "next/headers";
import { currentAccount } from "@/lib/account";
import { localDateKey } from "@/lib/local-date";
import { dateKeyIn, TIME_ZONE_COOKIE } from "@/lib/time-zone";
import { shuffled } from "@/lib/shuffle";
import { getStreak } from "@/lib/listen-days";
import type { StreakView } from "@/lib/streak";
import { isFinishedAt, isResumableAt, MIN_RESUME_SECONDS } from "@/lib/resume";
import type { PlayerTrack, ReciterSummary } from "@/lib/types";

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
    // The same fallback the player draws: a track's own cover, else its
    // reciter's photo, else the reciter's initials.
    artworkUrl:
      artworkUrlFor(row.coverUrl ?? row.reciter.photoUrl) ?? initialsArtworkUrlFor(row.reciter.name),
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

/** Surah order first, then title — the order you'd expect to listen in. */
const TRACK_ORDER = [
  { surahNumber: "asc" },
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
  const total = SURAH_AYAH_COUNTS[surahNumber - 1] ?? 0;
  const whole = (r: (typeof rows)[number]) =>
    (r.ayahStart ?? 1) <= 1 && (r.ayahEnd == null || r.ayahEnd >= total);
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
    orderBy: { createdAt: "desc" },
    take: limit,
  });
  return rows.map(toPlayerTrack);
}

/**
 * A random sample of the library, for the home page's shuffle.
 *
 * Shuffled here rather than in the browser so the whole library never has to
 * be serialised to the phone — only the slice that gets played. The default
 * limit mirrors MAX_PERSISTED_QUEUE in components/player-provider.tsx, so a
 * shuffled queue survives a reload whole instead of being clipped on save.
 *
 * Postgres has no `ORDER BY random()` through Prisma's query API, and ordering
 * by it in raw SQL would sort the whole table anyway; rows here are small and
 * this only runs on a deliberate tap.
 */
export async function getShuffleTracks(limit = 300): Promise<PlayerTrack[]> {
  const rows = await prisma.track.findMany({
    where: publishedWhere(),
    include: await trackInclude(),
    omit: TRACK_OMIT,
  });
  return shuffled(rows).slice(0, limit).map(toPlayerTrack);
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

  const index = await prisma.track.findMany({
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

  const scored = index
    .map((t) => ({
      t,
      score: scoreTrack(tokens, {
        surah: nameOf(t.surahName ?? ""),
        surahArabic: t.surahNumber ? nameOf(SURAH_NAMES_ARABIC[t.surahNumber - 1] ?? "") : undefined,
        title: nameOf(t.title),
        reciter: nameOf(t.reciter.name),
        surahNumber: t.surahNumber,
      }),
    }))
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
    where: { id: { in: ranked.map((r) => r.t.id) } },
    include: await trackInclude(),
    omit: TRACK_OMIT,
  });
  const byId = new Map(rows.map((row) => [row.id, row]));

  return ranked.flatMap((r) => {
    const row = byId.get(r.t.id);
    return row ? [toPlayerTrack(row)] : [];
  });
}

export async function searchReciters(query: string): Promise<ReciterSummary[]> {
  const tokens = queryTokens(query);
  if (tokens.length === 0) return [];

  const rows = await prisma.reciter.findMany({
    orderBy: { name: "asc" },
    include: { _count: { select: { tracks: { where: { publishedAt: { not: null } } } } } },
  });

  const scored = rows
    .map((r) => ({ r, score: scoreName(tokens, nameOf(r.name)) }))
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
 * The grid at the top of Home: what you're partway through and what you play
 * most, each once, in the order you last played them. Spotify's shortcut
 * grid, which is recent and frequent in one place for the same reason, and
 * ordered the same way.
 *
 * Until Nov 2026 these were three sections — a large resume card, an "Also
 * in progress" strip and an "On repeat" grid — and the owner's usual few sat
 * in two or three of them at once, a fourth time in the player bar. One list
 * is what makes "each recitation once" a property of the data rather than
 * something three components have to agree on.
 *
 * By recency rather than partway-first, measured on the local library the
 * day this was built: partway-first filled all eight tiles with
 * recitations left partway — four of them Al-Baqarahs stopped a few minutes
 * into two or three hours — and pushed every one of the usual few off Home,
 * which is the one thing "On repeat" was built to stop. By recency, a
 * recitation abandoned weeks ago ages out as the usual few are played, and
 * the first tile is always the last thing you heard.
 *
 * A most-played recitation keeps its saved position only while it's really
 * partway through. The rest are cleared here, so the tile starts from the
 * top and draws no progress: a position left in the closing seconds would
 * otherwise resume into the aameen.
 */
export async function getHomeShortcuts(limit = 8): Promise<PlayerTrack[]> {
  const { accountId } = await currentAccount();
  const include = { track: { include: trackIncludeFor(accountId), omit: TRACK_OMIT } };
  const [partway, usual] = await Promise.all([
    prisma.trackState.findMany({
      where: { accountId, resumePositionSeconds: { gte: MIN_RESUME_SECONDS }, track: publishedWhere() },
      orderBy: { lastPlayedAt: "desc" },
      // Over-fetched for the same reason as getContinueListening: "not
      // nearly finished" compares two columns, which is filtered below.
      take: limit * 4,
      include,
    }),
    prisma.trackState.findMany({
      where: { accountId, playCount: { gt: 0 }, track: publishedWhere() },
      orderBy: [{ playCount: "desc" }, { lastPlayedAt: "desc" }],
      take: limit,
      include,
    }),
  ]);

  const byId = new Map<string, { track: PlayerTrack; lastPlayedAt: number }>();
  const add = (state: (typeof partway)[number]) => {
    if (byId.has(state.trackId)) return;
    const track = toPlayerTrack(state.track);
    const at = track.resumePositionSeconds ?? 0;
    byId.set(state.trackId, {
      track: isResumableAt(at, track.durationSeconds) ? track : { ...track, resumePositionSeconds: null },
      lastPlayedAt: state.lastPlayedAt?.getTime() ?? 0,
    });
  };
  partway
    .filter((s) => !isFinishedAt(s.resumePositionSeconds ?? 0, s.track.durationSeconds))
    .slice(0, limit)
    .forEach(add);
  usual.forEach(add);

  return [...byId.values()]
    .sort((a, b) => b.lastPlayedAt - a.lastPlayedAt)
    .slice(0, limit)
    .map((e) => e.track);
}

/**
 * Anything awaiting confirmation: never published, no surah at all, or a
 * low-confidence guess. Built fresh each call — Prisma's filter types are
 * mutable, so a shared `as const` object won't type-check.
 */
function needsReviewWhere() {
  return {
    OR: [{ publishedAt: null }, { surahNumber: null }, { needsReview: true }],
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
 * The current calendar month on the phone's clock, as the YYYY-MM prefix
 * ReciterListenDay rows are keyed by. The server runs in UTC, which is a
 * different month for hours at every month's end — see
 * components/time-zone-cookie.tsx. Falls back to the server's clock outside a
 * request or before the phone has said where it is.
 */
async function currentMonthPrefix(): Promise<string> {
  let zone: string | undefined;
  try {
    zone = (await cookies()).get(TIME_ZONE_COOKIE)?.value;
  } catch {
    // Not in a request (a script): the server's clock.
  }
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
  let zone: string | undefined;
  try {
    zone = (await cookies()).get(TIME_ZONE_COOKIE)?.value;
  } catch {
    return null;
  }
  const today = dateKeyIn(zone);
  if (!today) return null;
  const { accountId } = await currentAccount();
  return getStreak(accountId, today);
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

/** Reciters ranked by how many minutes you've listened to them this month. */
export async function getMostListenedReciters(limit = 4): Promise<MostListenedReciter[]> {
  const { accountId } = await currentAccount();
  const grouped = await prisma.reciterListenDay.groupBy({
    by: ["reciterId"],
    where: { accountId, date: { startsWith: await currentMonthPrefix() } },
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
 * The recitations this person played most, all-time, for the account screen.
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

/** What this person played most recently, newest first, for Library. */
export async function getRecentlyPlayedTracks(limit = 6): Promise<PlayerTrack[]> {
  const { accountId } = await currentAccount();
  const states = await prisma.trackState.findMany({
    where: { accountId, lastPlayedAt: { not: null }, track: publishedWhere() },
    orderBy: { lastPlayedAt: "desc" },
    take: limit,
    include: { track: { include: trackIncludeFor(accountId), omit: TRACK_OMIT } },
  });
  return states.map((s) => toPlayerTrack(s.track));
}

export type RecentlyPlayedReciter = ReciterSummary & {
  /** Surahs of theirs played most recently, newest first. */
  surahs: string[];
};

/**
 * Reciters in the order you last played them, each with what of theirs you
 * played. Read off TrackState.lastPlayedAt rather than a history table, which
 * doesn't exist: the sixty most recent plays are plenty to find six people.
 */
export async function getRecentlyPlayedReciters(limit = 6): Promise<RecentlyPlayedReciter[]> {
  const { accountId } = await currentAccount();
  const states = await prisma.trackState.findMany({
    where: { accountId, lastPlayedAt: { not: null }, track: publishedWhere() },
    orderBy: { lastPlayedAt: "desc" },
    take: 60,
    select: {
      track: {
        select: {
          surahName: true,
          title: true,
          reciter: { include: { _count: { select: { tracks: true } } } },
        },
      },
    },
  });
  const rows = states.map((s) => s.track);

  const byReciter = new Map<string, RecentlyPlayedReciter>();
  for (const row of rows) {
    const r = row.reciter;
    let entry = byReciter.get(r.id);
    if (!entry) {
      if (byReciter.size >= limit) continue;
      entry = {
        id: r.id,
        name: r.name,
        bio: r.bio,
        photoUrl: r.photoUrl,
        trackCount: r._count.tracks,
        surahs: [],
      };
      byReciter.set(r.id, entry);
    }
    const label = row.surahName ?? row.title;
    if (!entry.surahs.includes(label)) entry.surahs.push(label);
  }
  return [...byReciter.values()];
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
        take: 1,
        select: {
          track: { select: { coverUrl: true, reciter: { select: { photoUrl: true } } } },
        },
      },
    },
  });
  return rows.map(({ tracks, ...p }) => ({
    ...p,
    coverUrl: tracks[0] ? (tracks[0].track.coverUrl ?? tracks[0].track.reciter.photoUrl) : null,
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
