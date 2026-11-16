/**
 * Covers `needsReview` — what gets published without anyone looking at it.
 *
 * Synthetic sections rather than audio, so this runs anywhere: the thing under
 * test is the rule, and the measurements that produced its constants are
 * recorded in lib/needs-review.ts. Every case below is a real section observed
 * across 7 recordings, with its real confidence and timings.
 *
 * The cases that matter most are the ones confidence scores *well*: those are
 * what a threshold-only design would have published.
 */
import type { SurahSection } from "@/lib/detect-boundaries";
import { needsReview, reviewSection } from "@/lib/needs-review";

const section = (
  surahNumber: number,
  surahName: string,
  startSeconds: number,
  endSeconds: number | null,
  confidence: number,
  ayahStart: number | null = null,
  ayahEnd: number | null = null,
): SurahSection => ({
  surahNumber,
  surahName,
  startSeconds,
  endSeconds,
  ayahStart,
  ayahEnd,
  confidence,
});

const cases: { name: string; section: SurahSection; duration: number; flagged: boolean }[] = [
  // --- confidence says fine, and it is ---
  {
    name: "clean single-surah recitation",
    section: section(26, "Ash-Shu'ara", 0, 773, 0.71, 1, 102),
    duration: 773,
    flagged: false,
  },
  {
    name: "a real Al-Fatihah, well inside its bound",
    section: section(1, "Al-Fatihah", 0, 70, 1.0),
    duration: 70,
    flagged: false,
  },
  {
    name: "slow Taraweeh mujawwad — the slowest plausible pace seen (3.80 s/word)",
    section: section(2, "Al-Baqarah", 69, 403, 0.808, 1, 9),
    duration: 403,
    flagged: false,
  },
  {
    name: "correct section that a stricter confidence bar would have flagged",
    section: section(39, "Az-Zumar", 1043, 1428, 0.633, 53, 73),
    duration: 2606,
    flagged: false,
  },

  // --- confidence says fine, and it is not. These are the point. ---
  {
    name: "10 minutes labelled Al-Kafirun, at confidence 1.000",
    section: section(109, "Al-Kafirun", 1970, null, 1.0),
    duration: 2606,
    flagged: true,
  },
  {
    name: "six-minute Al-Fatihah, at confidence 1.000",
    section: section(1, "Al-Fatihah", 0, 370, 1.0),
    duration: 2606,
    flagged: true,
  },
  {
    name: "155s Al-Fatihah, at confidence 0.875",
    section: section(1, "Al-Fatihah", 687, 842, 0.875),
    duration: 1630,
    flagged: true,
  },
  {
    name: "3 minutes for two ayat of Al-A'raf — the shared-narrative mislabel",
    section: section(7, "Al-A'raf", 256, 436, 0.6, 111, 112),
    duration: 760,
    flagged: true,
  },
  {
    name: "45s for one ayah of Hud, at confidence 0.700",
    section: section(11, "Hud", 579, 624, 0.7, 39, 39),
    duration: 2606,
    flagged: true,
  },

  // --- confidence does its own job ---
  {
    name: "below the confidence bar",
    section: section(2, "Al-Baqarah", 982, 1025, 0.5, 35, 36),
    duration: 1429,
    flagged: true,
  },
  {
    name: "unidentified stretch",
    section: section(0, "", 0, 100, 0),
    duration: 100,
    flagged: true,
  },
];

let failures = 0;

for (const c of cases) {
  const reasons = reviewSection(c.section, c.duration);
  const got = reasons.length > 0;
  const ok = got === c.flagged;
  if (!ok) failures++;
  console.log(
    `${ok ? "ok  " : "FAIL"}  ${c.flagged ? "flag " : "pass "}  ${c.name}` +
      (reasons.length ? `\n        ${reasons.join("\n        ")}` : ""),
  );
}

// A track is held if any one of its sections is, since the sections tile the
// recording and a wrong one means some of this audio is filed wrongly.
const mixed = needsReview({
  sections: [
    section(26, "Ash-Shu'ara", 0, 400, 0.9, 1, 48),
    section(109, "Al-Kafirun", 400, 770, 1.0),
  ],
  durationSeconds: 770,
});
if (!mixed.needsReview) {
  console.log("FAIL  one bad section should hold the whole track");
  failures++;
} else {
  console.log(`ok    one bad section holds the track (${mixed.reasons.length} reason[s])`);
}

// An over-long Fatihah says where a seam landed, not that the track is
// mislabelled — and findSections produces them constantly. Holding on it asks
// for a human to confirm a label the finding says nothing about.
const fatihahOverrun = needsReview({
  sections: [
    section(1, "Al-Fatihah", 0, 370, 1.0),
    section(39, "Az-Zumar", 370, 900, 0.9, 29, 52),
  ],
  durationSeconds: 900,
});
if (fatihahOverrun.needsReview) {
  console.log(`FAIL  an over-long Fatihah alone should not hold the track (${fatihahOverrun.reasons.join("; ")})`);
  failures++;
} else {
  console.log("ok    an over-long Fatihah alone does not hold the track");
}

const empty = needsReview({ sections: [], durationSeconds: 100 });
if (!empty.needsReview) {
  console.log("FAIL  a recording with nothing identified must be held");
  failures++;
} else {
  console.log("ok    nothing identified is held");
}

// A clip too short to have sections is one section, labelled by what detection
// made of it. Eight of nine real TikTok clips were held on the line above
// before this — two of them detected at 1.000.
{
  const clip = needsReview({
    sections: [],
    durationSeconds: 37,
    detection: { surahNumber: 8, surahName: "Al-Anfal", ayahStart: 32, ayahEnd: 33, confidence: 1 },
  });
  if (clip.needsReview) {
    console.log(`FAIL  a short clip detected from the audio must not be held: ${clip.reasons.join("; ")}`);
    failures++;
  } else console.log("ok    a short clip detected from the audio is not held");

  // The pace check still applies to it: three minutes of audio is not two ayat.
  const padded = needsReview({
    sections: [],
    durationSeconds: 600,
    detection: { surahNumber: 8, surahName: "Al-Anfal", ayahStart: 32, ayahEnd: 33, confidence: 1 },
  });
  if (!padded.needsReview) {
    console.log("FAIL  a detection far too short for its recording must be held");
    failures++;
  } else console.log("ok    a detection far too short for its recording is held");

  // A surah from the title alone — nothing heard — is still nothing identified.
  const titled = needsReview({
    sections: [],
    durationSeconds: 179,
    detection: { surahNumber: 89, surahName: "Al-Fajr", ayahStart: null, ayahEnd: null, confidence: null },
  });
  if (!titled.needsReview) {
    console.log("FAIL  a title's surah with nothing heard must be held");
    failures++;
  } else console.log("ok    a title's surah with nothing heard is held");
}

console.log(failures === 0 ? "\nOK" : `\n${failures} failure(s)`);
process.exit(failures === 0 ? 0 : 1);
