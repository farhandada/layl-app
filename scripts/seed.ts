/**
 * Seeds the library from mp3quran.net's free API.
 *
 * Audio is streamed straight from their CDN (which supports HTTP Range, so
 * seeking works) — nothing is copied into your own storage.
 *
 *   pnpm seed                 curated set of well-known reciters
 *   pnpm seed --all           every reciter the API lists (241, very large)
 *   pnpm seed --reciter=Ajmy  only reciters whose name contains "Ajmy"
 *   pnpm seed --reciter="Idrees Abkr" --as="Idrees Abkar" --draft
 *
 * --as names a new reciter in the spelling in wide use rather than
 * mp3quran's own ("Abkr", "Alsudaes"); the API's name goes into
 * lib/reciter-aliases.ts for search. It needs exactly one match.
 * --draft leaves the tracks unpublished: a seed lands with no length, no
 * loudness and no timings, so a new reciter is published once those are in
 * and his files have been checked (CBR, both channels the right way round).
 *
 * Never run a bare `pnpm seed` against production: the library holds the
 * curated ten under the old serverN.mp3quran.net addresses and the API now
 * answers with cdn.mp3quran.net ones, so nothing would be skipped as a
 * duplicate and every surah would arrive a second time.
 *
 * Re-running is safe: tracks are keyed on their source URL and skipped if present.
 */
import "dotenv/config";
import { prisma } from "../lib/prisma";
import { SURAH_NAMES } from "../lib/surahs";
import { linkReciterImages } from "./link-reciter-images";

const API_URL = "https://mp3quran.net/api/v3/reciters?language=eng";

/** Names verified present in the API. Matched case-insensitively as substrings. */
const CURATED = [
  "Abdulbasit Abdulsamad",
  // Mishary Alafasi was here: deleted from the library at the owner's word
  // (Dec 11 2026). Kept off this list so a seed never brings him back.
  "Maher Al-Muaiqly",
  "Saud Al-Shuraim",
  "Saad Al-Ghamdi",
  "Yasser Al-Dosari",
  "Ahmad Al-Ajmy",
  "Hani Arrifai",
  "Mohammed Siddiq Al-Minshawi",
  "Shaik Abu Bakr Al Shatri",
];

type Moshaf = {
  id: number;
  name: string;
  server: string;
  surah_total: number;
  surah_list: string;
};

type ApiReciter = { id: number; name: string; moshaf: Moshaf[] };

/** Prefers a complete Hafs Murattal recording — the standard full recitation. */
function pickMoshaf(moshafs: Moshaf[]): Moshaf | null {
  if (moshafs.length === 0) return null;

  const complete = moshafs.filter((m) => m.surah_total >= 114);
  const pool = complete.length > 0 ? complete : moshafs;

  return (
    pool.find((m) => /hafs/i.test(m.name) && /murattal/i.test(m.name)) ??
    pool.find((m) => /murattal/i.test(m.name)) ??
    pool[0]
  );
}

function audioUrl(server: string, surah: number): string {
  const base = server.endsWith("/") ? server : `${server}/`;
  return `${base}${String(surah).padStart(3, "0")}.mp3`;
}

async function main() {
  const args = process.argv.slice(2);
  const all = args.includes("--all");
  const filterArg = args.find((a) => a.startsWith("--reciter="));
  const filter = filterArg?.slice("--reciter=".length).toLowerCase();
  const asArg = args.find((a) => a.startsWith("--as="))?.slice("--as=".length).trim();
  const draft = args.includes("--draft");

  console.log("Fetching reciter list…");
  const res = await fetch(API_URL, { redirect: "follow" });
  if (!res.ok) throw new Error(`API returned ${res.status}`);

  const data = (await res.json()) as { reciters?: ApiReciter[] };
  const allReciters = data.reciters ?? [];
  console.log(`API listed ${allReciters.length} reciters.`);

  let selected: ApiReciter[];
  if (filter) {
    selected = allReciters.filter((r) => r.name.toLowerCase().includes(filter));
  } else if (all) {
    selected = allReciters;
  } else {
    const wanted = CURATED.map((n) => n.toLowerCase());
    selected = allReciters.filter((r) =>
      wanted.some((w) => r.name.toLowerCase().includes(w)),
    );
  }

  if (selected.length === 0) {
    console.log("No reciters matched — nothing to seed.");
    return;
  }

  if (asArg && selected.length !== 1) {
    throw new Error(`--as needs exactly one reciter; --reciter matched ${selected.length}`);
  }

  console.log(`Seeding ${selected.length} reciter(s)…\n`);
  let totalAdded = 0;

  for (const entry of selected) {
    const moshaf = pickMoshaf(entry.moshaf ?? []);
    if (!moshaf) {
      console.log(`  ${entry.name}: no recordings listed, skipped`);
      continue;
    }

    const reciter = await prisma.reciter.upsert({
      where: { name: asArg ?? entry.name },
      create: { name: asArg ?? entry.name, bio: moshaf.name },
      update: {},
    });

    const surahNumbers = moshaf.surah_list
      .split(",")
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isInteger(n) && n >= 1 && n <= 114);

    const rows = surahNumbers.map((number) => ({
      reciterId: reciter.id,
      title: SURAH_NAMES[number - 1],
      surahName: SURAH_NAMES[number - 1],
      surahNumber: number,
      audioUrl: audioUrl(moshaf.server, number),
      sourceUrl: audioUrl(moshaf.server, number),
      // The API doesn't publish durations. Playback fills this in, and
      // `pnpm durations:backfill` fills in everything that hasn't been played.
      durationSeconds: 0,
      // Published as it lands: the surah is mp3quran's own label for the
      // file, not a guess. Without it every seeded track was a draft, out of
      // every list — Hassan Saleh's 114 sat unseen for a day (Dec 4 2026).
      publishedAt: draft ? null : new Date(),
    }));

    const { count } = await prisma.track.createMany({
      data: rows,
      skipDuplicates: true,
    });

    totalAdded += count;
    console.log(
      `  ${reciter.name}: ${count} added${draft ? " as drafts" : ""} from ${moshaf.server}${
        count < rows.length ? ` (${rows.length - count} already present)` : ""
      }`,
    );
  }

  // Pick up any curated photos already sitting in public/reciters/.
  const { linked } = await linkReciterImages({ quiet: true });
  if (linked > 0) console.log(`\nAttached ${linked} reciter photo(s).`);

  const [reciterCount, trackCount] = await Promise.all([
    prisma.reciter.count(),
    prisma.track.count(),
  ]);

  console.log(
    `\nDone. Added ${totalAdded} tracks. Library now has ${reciterCount} reciters / ${trackCount} tracks.`,
  );
}

main()
  .catch((err) => {
    console.error("\nSeed failed:", err.message);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
