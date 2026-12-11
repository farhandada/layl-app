// What Discover draws, per recording (each recording counted once): how
// often the passage is whole sections of the Qur'an. Counts only.
import "dotenv/config";
import { prisma } from "../lib/prisma";
import { Prisma } from "../app/generated/prisma/client";
import { followAlongOffered, MEASURED_METHODS, parseAyahTimeline } from "../lib/ayah-timeline";
import * as C from "../lib/clips";
import { sectionEnds } from "../lib/quran-sections";
import { timedAyat } from "../lib/track-ayat";
(async () => {
  const rows = await prisma.track.findMany({ where: { publishedAt: { not: null }, surahNumber: { not: null }, ayahTimings: { not: Prisma.DbNull } }, select: { reciterId: true, surahNumber: true, ayahTimings: true, editMap: true, durationSeconds: true } });
  let recs = 0, withClip = 0, whole = 0, lone = 0, loneCut = 0, startOk = 0, endOk = 0, litAll = 0, total = 0, over = 0, drawnLen = 0;
  const surahs = new Map<number, number>(); const reciters = new Map<string, number>(); const lens: number[] = [];
  for (const r of rows) {
    const tl = parseAyahTimeline(r.ayahTimings);
    if (!tl || tl.surahNumber !== r.surahNumber || !MEASURED_METHODS.includes(tl.method) || !followAlongOffered(tl)) continue;
    recs++;
    if (!surahs.has(tl.surahNumber)) surahs.set(tl.surahNumber, 0);
    if (!reciters.has(r.reciterId)) reciters.set(r.reciterId, 0);
    const ayat = timedAyat(tl, r);
    const lit = (a: (typeof ayat)[number]) => { if (!a.wordStarts) return false; const n = a.text.split(/\s+/).filter(Boolean).length; return a.wordOrder ? a.wordOrder.every((k) => k < n) : a.wordStarts.length === n; };
    const ends = sectionEnds(tl.surahNumber); const starts = new Set([1, ...ends.map((e) => e + 1)]); const endSet = new Set(ends);
    const clips: C.Clip[] = (C as any).makeClipsWithLit ? (C as any).makeClipsWithLit(ayat, lit) : (C.makeClips as any)(ayat, ends);
    if (!clips.length) continue;
    withClip++; total += clips.length;
    surahs.set(tl.surahNumber, surahs.get(tl.surahNumber)! + 1); reciters.set(r.reciterId, reciters.get(r.reciterId)! + 1);
    const inside = (c: C.Clip) => ayat.filter((a) => a.ayah > 0 && a.startSeconds >= c.startSeconds - 0.01 && a.endSeconds <= c.endSeconds + 0.01);
    const w = clips.map((c) => C.lengthWeight(Math.max(0, ...inside(c).map((a) => a.text.length))) * ((C as any).wordWeight ? (C as any).wordWeight(inside(c).filter(lit).length, inside(c).length) : 1) * ((C as any).runWeight ? (C as any).runWeight(c.endSeconds - c.startSeconds) : 1));
    const sum = w.reduce((a, b) => a + b, 0);
    clips.forEach((c, i) => {
      const p = w[i] / sum; const s = starts.has(c.ayahFrom), e = endSet.has(c.ayahTo);
      if (s) startOk += p; if (e) endOk += p; if (s && e) whole += p;
      if (c.ayahFrom === c.ayahTo) { lone += p; if (!(s && e)) loneCut += p; }
      if (inside(c).every(lit)) litAll += p;
      lens.push(c.endSeconds - c.startSeconds); if (c.endSeconds - c.startSeconds > 120) over += p; drawnLen += p * (c.endSeconds - c.startSeconds);
    });
  }
  const pc = (x: number) => `${(100 * x / withClip).toFixed(1)}%`;
  lens.sort((a, b) => a - b);
  console.log(`recordings eligible ${recs}; with a passage ${withClip}; passages ${total}; median ${lens[lens.length >> 1]?.toFixed(0)}s`);
  console.log(`as drawn: whole sections ${pc(whole)}; opens on a section start ${pc(startOk)}; ends on a section end ${pc(endOk)}`);
  console.log(`as drawn: one ayah alone ${pc(lone)}; one ayah alone cut out of its section ${pc(loneCut)}; lit word by word throughout ${pc(litAll)}`);
  console.log(`as drawn: over two minutes ${pc(over)}; mean length ${(drawnLen / withClip).toFixed(0)}s`);
  const noS = [...surahs].filter(([, n]) => n === 0).map(([s]) => s).sort((a, b) => a - b);
  console.log(`surahs in the library ${surahs.size}; with no passage ${noS.length}: ${noS.join(" ")}`);
  const noR = [...reciters].filter(([, n]) => n === 0);
  console.log(`reciters ${reciters.size}; with no passage ${noR.length}; fewest recordings with a passage ${Math.min(...reciters.values())}`);
  await prisma.$disconnect();
})();
