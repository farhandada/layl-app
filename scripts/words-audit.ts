/**
 * Word by word, audited: how many published ayat light whole, and why.
 *
 *   pnpm words:audit                      totals by reason, worst recordings
 *   pnpm words:audit --surah 39 --ayah 75 every published recording of one ayah
 *
 * Read-only, and Track rows only: no listening table is read (CLAUDE.md).
 * Against production with the usual dotenv override ("Scripts against
 * production").
 *
 * "Lit" is decided by `timedAyat` (lib/track-ayat.ts), the one conversion
 * the phone is served from, so the audit can't disagree with the screen.
 * Each ayah it leaves whole is then given one reason, first that applies:
 *
 *   no timeline     the recording has no readable timeline for its surah
 *   never measured  a timeline, but no words stamped with WORDS_VERSION
 *   pass merged     words stored for the raw entry, but a pass beside it
 *                   moved the served start (`withPasses`), so the lookup
 *                   misses: a serving gap, not a measuring one
 *   re-timed        words stored for this ayah at a start no entry has now
 *   word count      words stored for this start, but not one per word
 *   edit cut        words stored, but an edit cuts between two of them
 *   refused         measured, and the measurer refused this ayah
 *
 * What fixes each is printed at the end.
 */
import "dotenv/config";
import { prisma } from "@/lib/prisma";
import { parseAyahTimeline, type AyahTimeline } from "@/lib/ayah-timeline";
import { isNoOp, keepRanges, parseEditMap, toEditedTime } from "@/lib/edit-map";
import { withPasses } from "@/lib/missed-passes";
import { ayahOwnText, basmalaText, loadBySurah } from "@/lib/quran-corpus";
import { timedAyat } from "@/lib/track-ayat";
import { WORDS_VERSION, parseWords, startsInEditedTime, wordsFor } from "@/lib/word-light";

const REASONS = [
  "no timeline",
  "never measured",
  "pass merged",
  "re-timed",
  "word count",
  "edit cut",
  "refused",
] as const;
type Reason = (typeof REASONS)[number];

/** Same tolerance as lib/word-light.ts: copied, not measured. */
const SAME_START_SECONDS = 0.01;

const FIX: Record<Reason, string> = {
  "no timeline": "pnpm ayat:align (recordings with no measured timeline)",
  "never measured": "pnpm words:measure --all",
  "pass merged": "serving: lib/track-ayat.ts looks words up after withPasses moved the start",
  "re-timed": "pnpm words:measure --all --refused",
  "word count": "pnpm words:measure --all --refused (stored list predates the text it is checked against)",
  "edit cut": "nothing to run: an edit cuts inside the ayah, so it lights whole by rule",
  refused: "pnpm words:measure --all --refused after the measurer passes more (WORDS_DEBUG=1 says which rule)",
};

type Track = {
  id: string;
  title: string;
  surahNumber: number | null;
  ayahStart: number | null;
  ayahEnd: number | null;
  ayahTimings: unknown;
  editMap: unknown;
  durationSeconds: number;
  playCount: number;
  reciter: { name: string } | null;
};

type Unlit = { ayah: number; start: number; reason: Reason };
type Audit = { track: Track; timeline: AyahTimeline | null; total: number; lit: number; unlit: Unlit[] };

function textOf(surah: number, ayah: number): string | null {
  if (ayah === 0) return basmalaText(surah);
  const a = loadBySurah().get(surah)?.find((x) => x.ayah === ayah);
  return a ? ayahOwnText(surah, ayah, a.text) : null;
}

const wordCount = (text: string) => text.split(/\s+/).filter(Boolean).length;

function audit(track: Track): Audit | null {
  if (!track.surahNumber) return null;
  const surah = track.surahNumber;
  const timeline = parseAyahTimeline(track.ayahTimings);
  if (!timeline || timeline.surahNumber !== surah) {
    const ayat = loadBySurah().get(surah) ?? [];
    const from = track.ayahStart ?? 1;
    const to = track.ayahEnd ?? ayat.length;
    const unlit = ayat
      .filter((a) => a.ayah >= from && a.ayah <= to)
      .map((a): Unlit => ({ ayah: a.ayah, start: NaN, reason: "no timeline" }));
    return { track, timeline: null, total: unlit.length, lit: 0, unlit };
  }

  // What the phone is served: the verdict on lit.
  const served = timedAyat(timeline, track);
  const servedLit = served.filter((a) => a.wordStarts).length;

  // The same entries, in original time, so each whole one can be explained.
  // Mirrors timedAyat's filters (text known, not collapsed by an edit).
  const map = parseEditMap(track.editMap);
  const edited = isNoOp(map) ? null : keepRanges(map, map.sourceDurationSeconds ?? track.durationSeconds);
  const toEdited = edited ? (x: number) => toEditedTime(edited, x) : null;
  const measuredRow = (track.ayahTimings as Record<string, unknown>).wordsCheck === WORDS_VERSION;
  const words = parseWords(track.ayahTimings);
  const raw = [...timeline.timings, ...(timeline.passes ?? [])];
  const same = (at: number, start: number) => Math.abs(at - start) <= SAME_START_SECONDS;

  let lit = 0;
  const unlit: Unlit[] = [];
  for (const t of withPasses(timeline.timings, timeline.passes)) {
    const text = textOf(surah, t.ayah);
    if (!text) continue;
    if (toEdited && toEdited(t.endSeconds) - toEdited(t.startSeconds) <= 0.05) continue;
    const n = wordCount(text);
    const hit = wordsFor(words, t, n);
    if (hit && startsInEditedTime(hit.starts, toEdited)) {
      lit++;
      continue;
    }
    let reason: Reason;
    const stored = words?.filter((w) => w.ayah === t.ayah) ?? [];
    // A raw entry folded into this one by withPasses: inside its span. An
    // ayah recited twice as two entries of its own is not one (a word list
    // for the other recitation says nothing about this one).
    const folded = raw.filter(
      (r) =>
        r.ayah === t.ayah &&
        !same(r.startSeconds, t.startSeconds) &&
        r.startSeconds >= t.startSeconds - SAME_START_SECONDS &&
        r.endSeconds <= t.endSeconds + SAME_START_SECONDS,
    );
    if (!measuredRow) reason = "never measured";
    else if (!hit && stored.some((w) => folded.some((r) => same(w.at, r.startSeconds)))) reason = "pass merged";
    else if (!hit && stored.some((w) => !raw.some((r) => r.ayah === t.ayah && same(w.at, r.startSeconds)))) reason = "re-timed";
    else if (!hit && stored.some((w) => same(w.at, t.startSeconds))) reason = "word count";
    else if (hit) reason = "edit cut";
    else reason = "refused";
    unlit.push({ ayah: t.ayah, start: t.startSeconds, reason });
  }
  if (lit !== servedLit) {
    // The mirror above drifted from lib/track-ayat.ts: say so rather than
    // print numbers that disagree with the screen.
    console.warn(`! ${track.id} ${track.title}: audit counts ${lit} lit, served ${servedLit} — fix this script`);
  }
  return { track, timeline, total: lit + unlit.length, lit, unlit };
}

const name = (t: Track) => `${t.reciter?.name ?? "?"} · ${t.title}`;
const pct = (a: number, b: number) => (b ? ((100 * a) / b).toFixed(1) : "0.0");
const fmt = (s: number) => (Number.isFinite(s) ? `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, "0")}` : "—");

async function main() {
  const args = process.argv.slice(2);
  const arg = (k: string) => {
    const i = args.indexOf(k);
    return i === -1 ? null : Number(args[i + 1]);
  };
  const surah = arg("--surah");
  const ayah = arg("--ayah");
  if ((surah === null) !== (ayah === null)) {
    console.error("usage: pnpm words:audit [--surah N --ayah M]");
    process.exit(1);
  }

  const tracks: Track[] = await prisma.track.findMany({
    where: {
      publishedAt: { not: null },
      reciter: { hiddenAt: null },
      ...(surah !== null ? { surahNumber: surah } : {}),
    },
    select: {
      id: true,
      title: true,
      surahNumber: true,
      ayahStart: true,
      ayahEnd: true,
      ayahTimings: true,
      editMap: true,
      durationSeconds: true,
      playCount: true,
      reciter: { select: { name: true } },
    },
    orderBy: [{ playCount: "desc" }, { createdAt: "asc" }],
  });
  await prisma.$disconnect();
  const audits = tracks.map(audit).filter((a): a is Audit => a !== null);

  if (surah !== null && ayah !== null) {
    const holding = audits.filter((a) =>
      a.timeline
        ? withPasses(a.timeline.timings, a.timeline.passes).some((t) => t.ayah === ayah)
        : (a.track.ayahStart ?? 1) <= ayah && ayah <= (a.track.ayahEnd ?? Infinity),
    );
    console.log(`${surah}:${ayah} — ${holding.length} published recording(s)\n`);
    for (const a of holding) {
      const whole = a.unlit.filter((u) => u.ayah === ayah);
      const entries = a.timeline ? withPasses(a.timeline.timings, a.timeline.passes).filter((t) => t.ayah === ayah).length : 1;
      const head = `${name(a.track)}  [${a.track.id}]  method=${a.timeline?.method ?? "none"}`;
      if (whole.length === 0) console.log(`${head}\n    word by word (${entries} entr${entries === 1 ? "y" : "ies"})`);
      else console.log(`${head}\n${whole.map((u) => `    whole at ${fmt(u.start)}: ${u.reason}`).join("\n")}`);
    }
    return;
  }

  const total = audits.reduce((s, a) => s + a.total, 0);
  const lit = audits.reduce((s, a) => s + a.lit, 0);
  console.log(`${audits.length} published recording(s), ${total} ayat served, ${lit} word by word (${pct(lit, total)}%)\n`);

  console.log("Whole, by reason (ayat · recordings):");
  for (const r of REASONS) {
    const n = audits.reduce((s, a) => s + a.unlit.filter((u) => u.reason === r).length, 0);
    const recs = audits.filter((a) => a.unlit.some((u) => u.reason === r)).length;
    if (n) console.log(`  ${r.padEnd(15)} ${String(n).padStart(6)} · ${recs}`);
  }
  const whisper = audits.filter((a) => a.timeline?.method === "whisper");
  console.log(`\nTimed by whisper, not measured: ${whisper.length} recording(s) (pnpm ayat:align re-measures them)`);

  console.log("\nWorst recordings (most ayat whole, most played first on ties):");
  for (const a of [...audits].sort((x, y) => y.unlit.length - x.unlit.length).slice(0, 15)) {
    if (!a.unlit.length) break;
    const by = REASONS.map((r) => [r, a.unlit.filter((u) => u.reason === r).length] as const)
      .filter(([, n]) => n)
      .map(([r, n]) => `${n} ${r}`)
      .join(", ");
    console.log(`  ${String(a.unlit.length).padStart(4)}/${a.total}  ${name(a.track)}  [${a.track.id}]  ${by}`);
  }

  console.log("\nTo fix:");
  for (const r of REASONS) {
    if (audits.some((a) => a.unlit.some((u) => u.reason === r))) console.log(`  ${r.padEnd(15)} ${FIX[r]}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
