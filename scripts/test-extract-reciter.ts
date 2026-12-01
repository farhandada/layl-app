/**
 * Covers lib/extract-reciter.ts — every source a name can come from, and the
 * decision about whether it may fill the field on its own.
 *
 * The cases that matter most are the ones that must yield nothing: a wrong
 * reciter is worse than a blank one, and every rejection here stands for a
 * real title or description that produced junk.
 */
import { extractReciter, type ReciterGuess } from "../lib/extract-reciter";

/** The library these cases are matched against. */
const LIBRARY = [
  { id: "1", name: "Abdulbasit Abdulsamad" },
  { id: "2", name: "Abu Bakr Al Shatri" },
  { id: "3", name: "Ahmad Al-Ajmy" },
  { id: "4", name: "Hani Arrifai" },
  { id: "5", name: "Maher Al-Muaiqly" },
  { id: "11", name: "Youssef Gebril" },
  { id: "6", name: "Mishary Alafasi" },
  { id: "7", name: "Mohammed Siddiq Al-Minshawi" },
  { id: "8", name: "Saad Al-Ghamdi" },
  { id: "9", name: "Saud Al-Shuraim" },
  { id: "10", name: "Yasser Al-Dosari" },
];

// The honorific is appended only when one was found, so a case that isn't about
// titles reads exactly as it did before this was added — and any case that
// starts inventing one becomes visible as a diff rather than blending in.
const show = (g: ReciterGuess | null) =>
  g === null
    ? "(none)"
    : `${g.name} · ${g.source} · ${g.existingId ? "existing" : "new"} · ${
        g.needsConfirmation ? "confirm" : "auto"
      }${g.honorific ? ` · +${g.honorific}` : ""}`;

let fail = 0;
const check = (label: string, got: string, want: string) => {
  const ok = got === want;
  if (!ok) fail++;
  console.log(
    `${ok ? "ok  " : "FAIL"}  ${label.padEnd(44)} ${got}${ok ? "" : `   want: ${want}`}`,
  );
};

type Case = {
  title?: string;
  channel?: string;
  description?: string;
  known?: { id: string; name: string }[];
  looksQuranic?: boolean;
};

const run = (c: Case) =>
  show(
    extractReciter({
      title: c.title ?? null,
      channel: c.channel ?? null,
      description: c.description ?? null,
      knownReciters: c.known ?? LIBRARY,
      looksQuranic: c.looksQuranic ?? true,
    }),
  );

// The video that prompted all this. The reciter is in the title, in the same
// field as the surah and a year, with no punctuation anywhere to split on.
const REPORTED =
  "NEW Abdullah Abualnaja BREATHTAKING Tarawih 2026 Surah Taha | Masjid al-Humera  تراويح ١٤٤٧ سورة طه";
const REPORTED_DESC =
  "Qari Abdullah Abualnaja a young rising quran reciter from the USA and makes his debut at Masjid Al-Humera, breathtakingly recites surah taha in tarawih 2026 in London Allahumma Baarik.";

console.log("=== the reported video ===");
check(
  "salvaged from the title",
  run({ title: REPORTED, channel: "Masjid Al-Humera", description: REPORTED_DESC }),
  "Abdullah Abualnaja · title · new · confirm",
);
check(
  "…and selects him once he exists",
  run({
    title: REPORTED,
    channel: "Masjid Al-Humera",
    description: REPORTED_DESC,
    known: [...LIBRARY, { id: "11", name: "Abdullah Abualnaja" }],
  }),
  "Abdullah Abualnaja · title · existing · auto",
);
check(
  "…matched despite an added honorific",
  run({
    title: REPORTED,
    known: [...LIBRARY, { id: "11", name: "Qari Abdullah Abualnaja" }],
  }),
  "Qari Abdullah Abualnaja · title · existing · auto",
);

console.log("\n=== a clean title field still wins, unchanged ===");
check(
  "existing reciter",
  run({ title: "Surah Al-Mulk | Mishary Alafasi" }),
  "Mishary Alafasi · title · existing · auto",
);
check(
  "spelling variant + honorific",
  run({ title: "Surah Al-Mulk | Sheikh Mishary Alafasy" }),
  "Mishary Alafasi · title · existing · auto · +Sheikh",
);
check(
  "unknown person now prompts",
  run({ title: "Surah Al-Mulk | Ahmad Nufais" }),
  "Ahmad Nufais · title · new · confirm",
);
check(
  "near-miss is not folded into a real reciter",
  run({ title: "Surah Al-Mulk | Ahmad Nufais" }).startsWith("Ahmad Nufais · title · new")
    ? "kept separate"
    : "MERGED",
  "kept separate",
);

console.log("\n=== salvage: the 2-word threshold, and where it flips ===");
check(
  "1 word left after cutting  -> nothing",
  run({ title: "NEW Abdullah BREATHTAKING Tarawih 2026 Surah Taha" }),
  "(none)",
);
check(
  "2 words left after cutting -> taken",
  run({ title: "NEW Abdullah Abualnaja BREATHTAKING Tarawih 2026 Surah Taha" }),
  "Abdullah Abualnaja · title · new · confirm",
);
// A reciter tagged in the caption — a real reel's whole caption was the first
// of these. Only ever someone already in the library.
check(
  "a tagged reciter already in the library is offered",
  run({
    title: "Video by chicago.recitations",
    channel: "Chicago recitations",
    description: "Qari @maher_almeaqli \n#muslim #quran #mujawwad #islam",
  }),
  // The handle runs "Al Meaqli" together, and in mp3quran's spelling, not the
  // stored one (renamed Dec 1 2026): his alias still finds him.
  "Maher Al-Muaiqly · description · existing · confirm · +Qari",
);
check(
  "the stored spelling tagged finds him too",
  run({ title: "Video by x", channel: "Quran Daily", description: "Sheikh @maher.almuaiqly #quran" }),
  "Maher Al-Muaiqly · description · existing · confirm · +Sheikh",
);
check(
  "a one-word alias cannot claim a stranger who shares it",
  run({ title: "Video by x", channel: "Quran Daily", description: "Qari @jibril_hassan reciting #quran" }),
  "(none)",
);
check(
  "a tag that is nobody in the library is not a reciter",
  run({ title: "Video by x", channel: "Quran Daily", description: "follow @quran.daily_ for more #quran" }),
  "(none)",
);
check(
  "a one-word tag cannot claim whoever shares the name",
  run({ title: "Video by x", channel: "Quran Daily", description: "Qari @ahmad reciting #quran" }),
  "(none)",
);
// Captions off real clips, which are sentences rather than "Name | Surah".
// Read field by field these offered "real", "Good way" and "Salatul Fajr
// Athan" as reciters.
check(
  "a sentence is not mined for a name",
  run({ title: "This is real: IMAM FROM BANGLADESH GOES VIRAL AFTER LEADING TARAWEEH IN HIS MELODIOUS VOICE" }),
  "(none)",
);
check(
  "nor is one with no capitals to mislead it",
  run({ title: "Good way to find where your local imam is reciting from in taraweeh" }),
  "(none)",
);
check(
  "the reciter a sentence names with a title is taken",
  run({ title: "Salatul Fajr Athan In Masjid Nabawi By Sheikh Hassan Khashuqji" }),
  "Hassan Khashuqji · title · new · confirm · +Sheikh",
);
check(
  "and from the middle of one",
  run({ title: "A humble recitation of Sheikh Dr. Abdullah Al-Juhani from the scholars' gathering" }),
  "Abdullah Al-Juhani · title · new · confirm · +Sheikh",
);
check(
  "honorific rides along, stripped but kept",
  run({ title: "Sheikh Yasser Al-Dosari Surah Ar-Rahman 2024" }),
  "Yasser Al-Dosari · title · existing · auto · +Sheikh",
);
check(
  "title punctuation and emoji don't break it",
  run({ title: "NEW!! (Abdullah Abualnaja) 🔥 Tarawih 2026 Surah Taha" }),
  "Abdullah Abualnaja · title · new · confirm",
);
check(
  "a hyphenated surname survives the cleanup",
  run({ title: "Tarawih 2026 — Yasser Al-Dosari!" }),
  "Yasser Al-Dosari · title · existing · auto",
);

console.log("\n=== an occasion word that is also a person's name ===");
// The heuristics run before the library is searched, so a word rejected here is
// rejected for someone who is genuinely called it — permanently, even after you
// add them by hand. Hence Ramadan and Eid are not in OCCASION_WORDS.
const WITH_RAMADAN = [...LIBRARY, { id: "12", name: "Ramadan Abdel-Muizz" }];
check(
  "a reciter called Ramadan is still found",
  run({ title: "Surah Al-Mulk | Ramadan Abdel-Muizz", known: WITH_RAMADAN }),
  "Ramadan Abdel-Muizz · title · existing · auto",
);
check(
  "…and salvaged out of a busy title too",
  run({ title: "Ramadan Abdel-Muizz Tarawih 2026 Surah Taha", known: WITH_RAMADAN }),
  "Ramadan Abdel-Muizz · title · existing · auto",
);
check(
  "…while the occasion alone is still not a name",
  run({ title: "Tarawih Nights 2026", known: WITH_RAMADAN }),
  "(none)",
);

console.log("\n=== a surah name that is also a person's name ===");
// "Surah Furqan" is announced, so it is cut; "Ibrahim" is not, so it survives.
check(
  "announced surah cut, bare name kept",
  run({ title: "Surah Furqan - Qari Ibrahim Idris" }),
  "Ibrahim Idris · title · new · confirm · +Qari",
);
check(
  "unannounced surah word is not cut",
  run({ title: "Tarawih 2026 Ibrahim Idris" }),
  "Ibrahim Idris · title · new · confirm",
);

console.log("\n=== the channel ===");
check("brand rejected", run({ title: "Tarawih 2026", channel: "Masjid Al-Humera" }), "(none)");
check(
  "person accepted",
  run({ title: "Surah Yasin", channel: "Ahmad Nufais" }),
  "Ahmad Nufais · channel · new · confirm",
);
// Title left empty so the channel is genuinely the thing under test.
check(
  "…but not without a Quranic signal",
  run({ channel: "Ahmad Nufais", looksQuranic: false }),
  "(none)",
);

console.log("\n=== the description: anchored only, and never auto-applied ===");
check(
  "honorific anchor finds the name",
  run({
    title: "Beautiful recitation",
    channel: "Quran Daily",
    description: "Recited by Sheikh Mishary Alafasi in Kuwait.",
  }),
  "Mishary Alafasi · description · existing · confirm · +Sheikh",
);
check(
  "no honorific -> nothing, even though the name is there",
  run({
    title: "Beautiful recitation",
    description: "Abdullah Abualnaja recites beautifully in London.",
  }),
  "(none)",
);
// The fragment that got description scanning removed in the first place.
check(
  "the historical junk case",
  run({
    title: "Surah Al-Kahf",
    description: "watch VRIC on their channel on March th for more",
  }),
  "(none)",
);
// The same description either side of the Quranic gate, so the flip is visible.
check(
  "anchored name, Quranic context present",
  run({ description: "Imam Malik joined us today.", looksQuranic: true }),
  "Malik · description · new · confirm · +Imam",
);
check(
  "…same text, gate closed -> nothing",
  run({ description: "Imam Malik joined us today.", looksQuranic: false }),
  "(none)",
);
check(
  "a URL cannot pose as a name",
  run({
    title: "Beautiful recitation",
    description: "Qari https://youtube.com/Watch Some Channel",
  }),
  "(none)",
);
check(
  "title outranks description",
  run({
    title: "Surah Al-Mulk | Mishary Alafasi",
    description: "Recited by Sheikh Saad Al-Ghamdi",
  }),
  "Mishary Alafasi · title · existing · auto",
);

console.log("\n=== the honorific: only from in front of the name ===");
// Taken from metadata deliberately, unlike the name — a caption writing
// "Sheikh Fulan" is stating how he's addressed. What keeps that safe is
// adjacency: the title has to sit directly in front of the name that was
// actually used, so the cases below that yield nothing matter most.
check(
  "no title in the source -> none",
  run({ title: "Surah Al-Mulk | Mishary Alafasi" }),
  "Mishary Alafasi · title · existing · auto",
);
check(
  "spelling is canonicalised, not stored raw",
  run({ title: "Surah Ar-Rahman | Shaykh Ahmad Nufais" }),
  "Ahmad Nufais · title · new · confirm · +Sheikh",
);
check(
  "…the same title glued to its article",
  run({ title: "Surah Ar-Rahman | Ash-Shaykh Ahmad Nufais" }),
  "Ahmad Nufais · title · new · confirm · +Sheikh",
);
check(
  "a name particle is not a title",
  run({ title: "Surah Al-Mulk | Abu Bakr Al Shatri" }),
  "Abu Bakr Al Shatri · title · existing · auto",
);
check(
  "an academic title is stripped but never stored",
  run({ title: "Surah Ar-Rahman | Dr Ahmad Nufais" }),
  "Ahmad Nufais · title · new · confirm",
);
check(
  "…and doesn't mask a real title behind it",
  run({ title: "Surah Ar-Rahman | Sheikh Dr Ahmad Nufais" }),
  "Ahmad Nufais · title · new · confirm · +Sheikh",
);
check(
  "a phrase anchor still reads the title after it",
  run({ description: "Recited by Qari Ahmad Nufais at home." }),
  "Ahmad Nufais · description · new · confirm · +Qari",
);
check(
  "…and yields none when there is no title",
  run({ description: "Recited by Ahmad Nufais at home." }),
  "Ahmad Nufais · description · new · confirm",
);
// The title has to introduce the name that was taken, not merely be present.
check(
  "a title elsewhere in the caption is not borrowed",
  run({
    title: "Surah Al-Mulk | Ahmad Nufais",
    description: "Filmed at the masjid of Sheikh Saad Al-Ghamdi.",
  }),
  "Ahmad Nufais · title · new · confirm",
);
check(
  "the channel can carry one too",
  run({ title: "Surah Yasin", channel: "Qari Ahmad Nufais" }),
  "Ahmad Nufais · channel · new · confirm · +Qari",
);

console.log("\n=== nothing trustworthy ===");
check("placeholder title alone", run({ title: "Video by someuser123" }), "(none)");
check("brand-only title", run({ title: "Quran Recitation HD | Islamic Media" }), "(none)");
check("empty everything", run({}), "(none)");

console.log(fail === 0 ? "\nAll pass." : `\n${fail} FAILING`);
process.exitCode = fail === 0 ? 0 : 1;
