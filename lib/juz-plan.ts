import "server-only";
/**
 * What Listen plays for a juz: one reciter's surahs in order, from the first
 * ayah not yet heard, and how long is left.
 *
 * A reciter is offered only where every surah of the juz is theirs whole,
 * published and measured, with a time for the ayah the juz opens on. Without
 * measured times nothing could tell what was heard. 16 reciters had all 30
 * when this was written (Dec 21 2026).
 *
 * Only the ayat the juz holds are read out of a timeline, and first only the
 * opening ones: Neon counts each byte (CLAUDE.md).
 */
import { Prisma } from "@/app/generated/prisma/client";
import { followAlongOffered, MEASURED_METHODS, parseAyahTimeline } from "@/lib/ayah-timeline";
import { isHeard, juzParts, parseHeard } from "@/lib/juz";
import { prisma } from "@/lib/prisma";
import { getTracksByIds } from "@/lib/queries";
import { SURAH_AYAH_COUNTS } from "@/lib/surahs";
import { ayahStart, timedAyat } from "@/lib/track-ayat";
import type { PlayerTrack } from "@/lib/types";

export type JuzPlan = {
  reciter: { id: string; name: string };
  reciters: { id: string; name: string }[];
  tracks: PlayerTrack[];
  /** Where Listen starts: the first ayah not heard. */
  index: number;
  startAt: number;
  leftSeconds: number;
  /** 0 to 1, by time. */
  heard: number;
};

type Row = {
  id: string;
  reciterId: string;
  reciter: string;
  surah: number;
  editMap: unknown;
  durationSeconds: number;
  timeline: unknown;
};

const small = Prisma.sql`'version', a->'version', 'method', a->'method', 'surahNumber', a->'surahNumber', 'readAlong', a->'readAlong', 'breaksCheck', a->'breaksCheck'`;

export async function juzPlan(accountId: string, juz: number, wanted: string | null): Promise<JuzPlan | null> {
  const parts = juzParts(juz);
  const partValues = Prisma.join(parts.map((p) => Prisma.sql`(${p.surah}::int, ${p.from}::int, ${p.to}::int, ${SURAH_AYAH_COUNTS[p.surah - 1]}::int)`));

  const found = await prisma.$queryRaw<Row[]>`
    SELECT t.id, t."reciterId", r.name AS reciter, t."surahNumber" AS surah, t."editMap", t."durationSeconds",
      jsonb_build_object(${small},
        'timings', jsonb_path_query_array(a, '$.timings[*] ? (@.ayah == $n || (@.ayah == 0 && $n == 1))', jsonb_build_object('n', p.first)),
        'passes', jsonb_path_query_array(a, '$.passes[*] ? (@.ayah == $n)', jsonb_build_object('n', p.first))
      ) AS timeline
    FROM (VALUES ${partValues}) AS p(surah, first, last, total)
    JOIN "Track" t ON t."surahNumber" = p.surah
    JOIN "Reciter" r ON r.id = t."reciterId"
    CROSS JOIN LATERAL (SELECT t."ayahTimings"::jsonb AS a) x
    WHERE t."publishedAt" IS NOT NULL AND t."needsReview" = false AND t."ayahTimings" IS NOT NULL
      AND COALESCE(t."ayahStart", 1) <= 1 AND (t."ayahEnd" IS NULL OR t."ayahEnd" >= p.total)
      AND a->>'method' = ANY(${MEASURED_METHODS as string[]})
    ORDER BY t."playCount" DESC, t.id`;

  const byReciter = new Map<string, { name: string; tracks: Map<number, Row> }>();
  for (const row of found) {
    const timeline = parseAyahTimeline(row.timeline);
    const part = parts.find((p) => p.surah === row.surah)!;
    if (!timeline || timeline.surahNumber !== row.surah || !followAlongOffered(timeline)) continue;
    if (ayahStart(timeline, row, part.from) === null) continue;
    const held = byReciter.get(row.reciterId) ?? { name: row.reciter, tracks: new Map<number, Row>() };
    // The most played, where a reciter has a surah twice.
    if (!held.tracks.has(row.surah)) held.tracks.set(row.surah, row);
    byReciter.set(row.reciterId, held);
  }
  const able = [...byReciter].filter(([, r]) => r.tracks.size === parts.length);
  if (able.length === 0) return null;

  // Theirs last time, or whoever they listen to most, or the one everyone does.
  const [own, heardRow] = await Promise.all([
    able.some(([id]) => id === wanted)
      ? []
      : prisma.reciterListenDay.groupBy({
          by: ["reciterId"],
          where: { accountId, reciterId: { in: able.map(([id]) => id) } },
          _sum: { secondsListened: true },
          orderBy: { _sum: { secondsListened: "desc" } },
          take: 1,
        }),
    prisma.juzHeard.findUnique({ where: { accountId_juz: { accountId, juz } }, select: { heard: true } }),
  ]);
  const [reciterId, reciter] = able.find(([id]) => id === wanted) ?? able.find(([id]) => id === own[0]?.reciterId) ?? able[0];
  const heard = parseHeard(heardRow?.heard ?? "");

  const ids = parts.map((p) => reciter.tracks.get(p.surah)!.id);
  const [timed, playable] = await Promise.all([
    prisma.$queryRaw<{ id: string; timeline: unknown }[]>`
      SELECT t.id, jsonb_build_object(${small},
        'timings', jsonb_path_query_array(a, '$.timings[*] ? (@.ayah >= $from && @.ayah <= $to || (@.ayah == 0 && $from == 1))', jsonb_build_object('from', p.first, 'to', p.last)),
        'passes', '[]'::jsonb
      ) AS timeline
      FROM (VALUES ${partValues}) AS p(surah, first, last, total)
      JOIN "Track" t ON t."surahNumber" = p.surah AND t.id = ANY(${ids})
      CROSS JOIN LATERAL (SELECT t."ayahTimings"::jsonb AS a) x`,
    getTracksByIds(ids),
  ]);
  const tracks = ids.map((id) => playable.find((t) => t.id === id)).filter((t) => t !== undefined);
  if (tracks.length !== ids.length) return null;

  let index = 0;
  let startAt: number | null = null;
  let total = 0;
  let left = 0;
  parts.forEach((part, i) => {
    const row = reciter.tracks.get(part.surah)!;
    const timeline = parseAyahTimeline(timed.find((t) => t.id === row.id)?.timeline);
    if (!timeline) return;
    for (const a of timedAyat(timeline, row)) {
      if (a.ayah < part.from) continue;
      const seconds = a.endSeconds - a.startSeconds;
      total += seconds;
      if (isHeard(heard, part.first + a.ayah - part.from)) continue;
      left += seconds;
      if (startAt === null) {
        index = i;
        // A surah's own beginning, with what is said before its first ayah.
        startAt = a.ayah === 1 ? 0 : a.startSeconds;
      }
    }
  });

  return {
    reciter: { id: reciterId, name: reciter.name },
    reciters: able.map(([id, r]) => ({ id, name: r.name })).sort((a, b) => a.name.localeCompare(b.name)),
    tracks,
    index,
    startAt: startAt ?? 0,
    leftSeconds: Math.round(left),
    heard: total > 0 ? 1 - left / total : 0,
  };
}
