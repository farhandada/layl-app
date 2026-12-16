/**
 * Takes ayah timings from the publisher instead of estimating them.
 *
 *   pnpm ayat:published --dry-run        say what would be written
 *   pnpm ayat:published                  every mp3quran recitation it covers
 *   pnpm ayat:published <trackId> ...    only these
 *
 * Almost the whole library streams from mp3quran, and mp3quran times its own
 * recordings: `api/v3/ayat_timing?surah=N&read=R` returns a start and end, in
 * milliseconds, for every ayah of a recitation. That is a better answer than
 * any alignment here can give, for three reasons that all showed up in one
 * afternoon of reading along on a phone in Nov 2026: it cannot mishear, it
 * cannot place an ayah's first letters on the ayah before it, and it lists
 * *every* ayah — the aligner's lists began at ayah 2 wherever whisper had
 * dropped a one-word opening or, in Al-Fatihah, the Basmala that is its ayah 1.
 * Scored the same way as the aligner, on three Yasser Al-Dosari recitations it
 * tied exactly: Al-An'am 20/24, Al-Baqarah 22/24, Al-Fatihah 6/6 starts on the
 * ayah, against a forced alignment that takes a day to run over the library
 * where this takes minutes.
 *
 * **The read id is not derivable from our URL.** The library holds the old
 * `serverN.mp3quran.net/<code>/` addresses and the timing API names reads by
 * the new `cdn.mp3quran.net/audio/<slug>/rN/` ones, with several reads per
 * reciter. READS below was matched by hand and then by length — a murattal
 * and a mujawwad of the same surah differ by minutes, so the last published
 * end against our stored duration says which recording a read is:
 *
 *                  surah 18, published end vs our duration
 *   basit    53    2331.5 vs 2332      (51 is the mujawwad: 4196)
 *   s_gmd    30    1754.8 vs 1758
 *   ajm       5    1621.8 vs 1622
 *   shur     31    1283.5 vs 1286
 *   hani     89    1720.6 vs 1729
 *   minsh   112    2095.6 vs 2102
 *   yasser   92    1741.9 vs 1744
 *   afs     123    1994.4 vs 1996
 *   shatri    4    1826.9 vs 1831
 *
 * Maher Al Meaqli is absent on purpose: the only read published for him is
 * the mujawwad (2247s) and the library has the murattal (1393s). His stay on
 * forced alignment.
 *
 * A table matched by hand is exactly the kind of thing that is wrong for one
 * surah in a thousand, so nothing is written on its say-so. Every track is
 * checked twice before it is stored — the published timeline has to be the
 * right *length* for our file and has to *agree with the timeline already
 * stored*, which was produced independently from the audio. A track failing
 * either keeps what it had and is named.
 *
 * Reciters seeded since keep mp3quran's new address,
 * `cdn.mp3quran.net/audio/<slug>/rN/`, and are keyed by `<slug>/rN`. That is
 * the very `folder_url` the timing API lists for the read
 * (`api/v3/ayat_timing/reads`), so the match is the publisher's own, not a
 * guess; the length check still applies to every track.
 */
import "dotenv/config";
import { measureWordsAfter } from "@/lib/words-after";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { AYAH_TIMELINE_VERSION, parseAyahTimeline, type AyahTiming } from "../lib/ayah-timeline";
import { prisma } from "../lib/prisma";
import { loadBySurah } from "../lib/quran-corpus";

const READS: Record<string, number> = {
  basit: 53,
  s_gmd: 30,
  ajm: 5,
  shur: 31,
  hani: 89,
  minsh: 112,
  yasser: 92,
  afs: 123,
  shatri: 4,
  // Hassan Saleh, seeded Dec 3 2026: folder_url hassan-saleh/r1/ is read 299.
  "hassan-saleh/r1": 299,
  // Seeded Dec 10 2026, each the read whose folder_url is the very folder
  // seeded (api/v3/ayat_timing/reads), as Hassan Saleh's was.
  "abdulrahman-sudais/r1": 54,
  "mahmoud-husary/r1": 118,
  "muhammad-ayyub/r1": 109,
  "ali-jaber/r1": 76,
  "raad-kurdi/r1": 221,
  "idrees-abkar/r1": 12,
  "nasser-qatami/r1": 86,
  "bandar-baleela/r1": 217,
  "khalid-jalil/r1": 20,
  "fares-abbad/r1": 81,
  // Badr Al Turki, seeded Dec 15 2026 (Aayan G.'s request): folder_url
  // badr-turki/r1/ is read 254.
  "badr-turki/r1": 254,
};

/**
 * How much shorter than our file the published timeline may end. Recordings
 * close on silence, and some on a few words after the last ayah — Shatri's
 * Al-Mulk runs 18s past its last ayah. It may not end *later* than the file.
 */
const MAX_TAIL_SECONDS = 30;

/**
 * How far a published start may sit from the stored one and still count as
 * agreeing, and what share of ayat must. Loose on purpose: the stored
 * timeline is the thing being replaced for inaccuracy, so this is not asking
 * whether it was right, only whether both describe the same recording. A
 * different recording disagrees by minutes and growing, not by seconds.
 */
const AGREE_SECONDS = 6;
const MIN_AGREEMENT = 0.6;

/**
 * A longer tail is accepted only where it is measured silent: at most this
 * many seconds of the audio after the published end may sound above
 * -40 dB. Hassan Saleh's files close on 60-110s of silence; after the
 * published end Al-Mulk sounds 0.9s, Ya-Sin 1.1s, Al-Baqarah 1.1s, Al-Ahqaf
 * 5.0s (the last word's fade), while At-Tawbah sounds 15.8s (9:129 itself
 * runs on past the published end, so it stays refused) and the reads whose
 * timeline stops early sound for minutes (An-Nur 1359s of 1429). A mean
 * level was tried first and failed: the last word's reverb in the first
 * second outweighs a minute of digital silence. Measured Dec 3 2026 with
 * ffmpeg silencedetect over HTTP, seeking by Range.
 */
const MAX_VOICED_TAIL_SECONDS = 6;

const execFileAsync = promisify(execFile);

/** Seconds that sound above -40 dB from `fromSeconds` to `toSeconds`, or null if unmeasured. */
async function voicedTailSeconds(url: string, fromSeconds: number, toSeconds: number): Promise<number | null> {
  try {
    const { stderr } = await execFileAsync(
      "ffmpeg",
      ["-hide_banner", "-nostats", "-ss", String(fromSeconds), "-i", url, "-af", "silencedetect=n=-40dB:d=0.5", "-f", "null", "-"],
      { maxBuffer: 4 * 1024 * 1024, timeout: 120_000 },
    );
    const length = toSeconds - fromSeconds;
    const starts = [...stderr.matchAll(/silence_start: (-?[\d.]+)/g)].map((m) => Math.max(0, Number(m[1])));
    const ends = [...stderr.matchAll(/silence_end: ([\d.]+)/g)].map((m) => Number(m[1]));
    const silent = starts.reduce((sum, start, i) => sum + Math.min(ends[i] ?? length, length) - start, 0);
    return Math.max(0, length - silent);
  } catch {
    return null;
  }
}


type Published = { ayah: number; start_time: number; end_time: number };

async function fetchTimings(read: number, surah: number): Promise<Published[] | null> {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(
        `https://mp3quran.net/api/v3/ayat_timing?surah=${surah}&read=${read}`,
        { headers: { "User-Agent": "Mozilla/5.0" }, signal: AbortSignal.timeout(30_000) },
      );
      if (res.ok) return (await res.json()) as Published[];
    } catch {
      // Retried below; a third failure is reported by the caller.
    }
    await new Promise((r) => setTimeout(r, attempt * 1500));
  }
  return null;
}

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes("--dry-run");
  const ids = args.filter((a) => !a.startsWith("--"));

  const tracks = await prisma.track.findMany({
    where: {
      audioUrl: { contains: "mp3quran.net/" },
      surahNumber: { not: null },
      // An edited track's offsets are still the original's, but nothing from
      // mp3quran has ever been edited here and this is not the place to find
      // out what happens when one has.
      originalAudioUrl: null,
      ...(ids.length ? { id: { in: ids } } : {}),
    },
    select: {
      id: true,
      title: true,
      audioUrl: true,
      surahNumber: true,
      durationSeconds: true,
      ayahTimings: true,
    },
    orderBy: [{ audioUrl: "asc" }],
  });

  const tally = { written: 0, current: 0, uncovered: 0, refused: 0 };
  const writtenIds: string[] = [];

  for (const track of tracks) {
    const code =
      /mp3quran\.net\/audio\/([^/]+\/r\d+)\/\d+\.mp3/.exec(track.audioUrl)?.[1] ??
      /mp3quran\.net\/([^/]+)\/\d+\.mp3/.exec(track.audioUrl)?.[1];
    const read = code ? READS[code] : undefined;
    if (!read) {
      tally.uncovered++;
      continue;
    }

    const stored = parseAyahTimeline(track.ayahTimings);
    if (stored?.method === "published" && stored.version === AYAH_TIMELINE_VERSION && !ids.length) {
      tally.current++;
      continue;
    }

    const surah = track.surahNumber!;
    const label = `${code} ${String(surah).padStart(3, "0")} ${track.title}`;
    // The API is somebody else's and free; one request at a time, unhurried.
    await new Promise((r) => setTimeout(r, 150));
    const published = await fetchTimings(read, surah);
    if (!published || published.length === 0) {
      tally.refused++;
      console.log(`  ${label} — refused: nothing published`);
      continue;
    }

    const numbered = published
      .filter((p) => p.ayah >= 1)
      .sort((a, b) => a.ayah - b.ayah)
      .map((p) => ({
        ayah: p.ayah,
        startSeconds: p.start_time / 1000,
        endSeconds: p.end_time / 1000,
        confidence: 1,
      }));

    const want = loadBySurah().get(surah)?.length ?? 0;
    const end = numbered[numbered.length - 1]?.endSeconds ?? 0;
    const monotonic = numbered.every(
      (t, i) => t.endSeconds >= t.startSeconds && (i === 0 || t.startSeconds >= numbered[i - 1].startSeconds),
    );

    let why: string | null = null;
    if (numbered.length !== want) why = `${numbered.length} ayat published, the surah has ${want}`;
    else if (!monotonic) why = "published times go backwards";
    else if (end > track.durationSeconds + 2) why = `published ends at ${end.toFixed(0)}s, our file is ${track.durationSeconds}s`;
    else if (end < track.durationSeconds - MAX_TAIL_SECONDS) {
      const voiced = await voicedTailSeconds(track.audioUrl, end, track.durationSeconds);
      if (voiced === null || voiced > MAX_VOICED_TAIL_SECONDS) {
        why =
          `published ends at ${end.toFixed(0)}s, our file runs to ${track.durationSeconds}s` +
          (voiced === null ? " (tail not measured)" : ` and ${voiced.toFixed(1)}s of it sounds`);
      }
    }

    // The independent check: what the audio itself was measured to say.
    let agreement: number | null = null;
    if (!why && stored) {
      const byAyah = new Map(stored.timings.map((t) => [t.ayah, t.startSeconds]));
      const shared = numbered.filter((t) => byAyah.has(t.ayah));
      if (shared.length >= 3) {
        const agree = shared.filter(
          (t) => Math.abs(t.startSeconds - byAyah.get(t.ayah)!) <= AGREE_SECONDS,
        ).length;
        agreement = agree / shared.length;
        if (agreement < MIN_AGREEMENT) {
          why = `only ${(agreement * 100).toFixed(0)}% of ayat within ${AGREE_SECONDS}s of the stored timeline`;
        }
      }
    }

    if (why) {
      tally.refused++;
      console.log(`  ${label} — refused: ${why}`);
      continue;
    }

    // The Basmala line. Some reads publish it as ayah 0 and some leave the
    // opening seconds unaccounted for; where they do, the stored timeline's
    // own measurement of it is kept, and failing that nothing is invented.
    const timings: AyahTiming[] = [...numbered];
    const zero = published.find((p) => p.ayah === 0);
    const opensAt = numbered[0].startSeconds;
    if (surah !== 1 && surah !== 9) {
      if (zero && zero.end_time > zero.start_time) {
        timings.unshift({ ayah: 0, startSeconds: zero.start_time / 1000, endSeconds: opensAt, confidence: 1 });
      } else {
        const measured = stored?.timings.find((t) => t.ayah === 0);
        if (measured && measured.startSeconds < opensAt - 1) {
          timings.unshift({ ayah: 0, startSeconds: measured.startSeconds, endSeconds: opensAt, confidence: 1 });
        }
      }
    }

    tally.written++;
    if (dryRun) {
      console.log(
        `  ${label} — ok, ${numbered.length} ayat` +
          (agreement === null ? "" : `, ${(agreement * 100).toFixed(0)}% agree`) +
          (timings[0].ayah === 0 ? ", basmala" : ""),
      );
      continue;
    }

    await prisma.track.update({
      where: { id: track.id },
      data: {
        ayahTimings: {
          version: AYAH_TIMELINE_VERSION,
          method: "published",
          surahNumber: surah,
          firstAyah: 1,
          lastAyah: want,
          coverage: 1,
          timings,
        },
      },
    });
    writtenIds.push(track.id);
  }

  console.log(
    `\n${dryRun ? "would write" : "wrote"} ${tally.written}, already current ${tally.current}, ` +
      `refused ${tally.refused}, not covered by a published read ${tally.uncovered}`,
  );
  measureWordsAfter(writtenIds);
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
