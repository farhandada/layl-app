/**
 * Covers `reattributeInterludes` — sections named as another surah that are
 * really the one being recited.
 *
 *   pnpm test:reattribute
 *
 * Every case is built from the vendored corpus, so "this stretch really is
 * Al-Baqarah 31-35" is a fact about the input rather than a judgement about a
 * recording. The pairs that matter are the two that look identical from the
 * outside: a stretch labelled Sad that is really Al-Baqarah (re-read) and a
 * stretch labelled Sad that really is Sad (left alone). Both sit in the same
 * place in the recording, and only their text tells them apart — which is the
 * entire premise of the rule, since the Adam and Iblis passage is told in
 * Al-Baqarah, Al-A'raf, Al-Hijr and Sad in nearly the same words.
 *
 * The margins are printed rather than asserted, so a change to
 * REATTRIBUTE_RATIO can be judged against how much room it actually had.
 */
import { arabicWords } from "@/lib/arabic";
import type { TranscriptSegment } from "@/lib/detect-audio";
import {
  reattributeInterludes,
  surahCoverage,
  type SurahSection,
} from "@/lib/detect-boundaries";
import { loadBySurah } from "@/lib/quran-corpus";

const BAQARAH = 2;
const FATIHAH = 1;
const SAD = 38;

function verbatim(surah: number, from: number, to: number): string {
  return loadBySurah()
    .get(surah)!
    .filter((a) => a.ayah >= from && a.ayah <= to)
    .map((a) => a.words.join(" "))
    .join(" ");
}

function seg(from: number, to: number, text: string): TranscriptSegment {
  return { startSeconds: from, endSeconds: to, text };
}

function section(
  surahNumber: number,
  surahName: string,
  startSeconds: number,
  endSeconds: number,
  ayahStart: number | null,
  ayahEnd: number | null,
): SurahSection {
  return { surahNumber, surahName, startSeconds, endSeconds, ayahStart, ayahEnd, confidence: 0.7 };
}

type Case = {
  name: string;
  why: string;
  /** The text of the middle, disputed stretch. */
  interlude: string;
  interludeLabel: { surah: number; name: string };
  /** Where the disputed stretch sits, and what surrounds it. */
  enclosed: boolean;
  expect: string;
};

const cases: Case[] = [
  {
    name: "mislabelled: really Al-Baqarah 31-35",
    why: "the real failure — 2:31-35 came back as Sad 74 because 2:34 and 38:74 are nearly the same words",
    interlude: verbatim(BAQARAH, 31, 35),
    interludeLabel: { surah: SAD, name: "Sad" },
    enclosed: true,
    expect: "Al-Baqarah 31-35",
  },
  {
    name: "genuinely Sad 71-85",
    why: "the same story, the same position, the same label — and it must survive, because it is that surah",
    interlude: verbatim(SAD, 71, 85),
    interludeLabel: { surah: SAD, name: "Sad" },
    enclosed: true,
    expect: "Sad 74-74",
  },
  {
    name: "mislabelled but not enclosed",
    why: "nothing of the filed surah follows it, so it could be where the recording moves on — left alone",
    interlude: verbatim(BAQARAH, 31, 35),
    interludeLabel: { surah: SAD, name: "Sad" },
    enclosed: false,
    expect: "Sad 74-74",
  },
  {
    name: "dhikr between rakahs",
    why: "neither surah explains it, so the ratio is noise — the coverage floor is what stops it being promoted",
    interlude: "الله أكبر سبحان ربي الأعلى سمع الله لمن حمده ربنا ولك الحمد الله أكبر",
    interludeLabel: { surah: SAD, name: "Sad" },
    enclosed: true,
    expect: "Sad 74-74",
  },
];

function run(c: Case): { got: string; covFiled: number; covLabel: number } {
  // 0-100 Al-Baqarah 1-14, 100-160 the disputed stretch, 160-200 Al-Fatihah,
  // 200-300 Al-Baqarah 41-53 (dropped when the case is not enclosed).
  const segments: TranscriptSegment[] = [
    seg(0, 100, verbatim(BAQARAH, 1, 14)),
    seg(100, 160, c.interlude),
    seg(160, 200, verbatim(FATIHAH, 1, 7)),
    ...(c.enclosed ? [seg(200, 300, verbatim(BAQARAH, 41, 53))] : []),
  ];

  const sections: SurahSection[] = [
    section(BAQARAH, "Al-Baqarah", 0, 100, 1, 14),
    section(c.interludeLabel.surah, c.interludeLabel.name, 100, 160, 74, 74),
    section(FATIHAH, "Al-Fatihah", 160, 200, null, null),
    ...(c.enclosed ? [section(BAQARAH, "Al-Baqarah", 200, 300, 41, 53)] : []),
  ];

  const out = reattributeInterludes(segments, sections, 300);
  const middle = out[1];
  const words = arabicWords(c.interlude);

  return {
    got: `${middle.surahName} ${middle.ayahStart ?? "?"}-${middle.ayahEnd ?? "?"}`,
    covFiled: surahCoverage(words, BAQARAH),
    covLabel: surahCoverage(words, c.interludeLabel.surah),
  };
}

function main() {
  let failures = 0;

  for (const c of cases) {
    const { got, covFiled, covLabel } = run(c);
    const ok = got === c.expect;
    if (!ok) failures++;

    console.log(`${ok ? "ok  " : "FAIL"}  ${c.name}`);
    console.log(`        ${c.why}`);
    console.log(
      `        reads as ${got}${ok ? "" : ` — want ${c.expect}`}` +
        `   [cov(Al-Baqarah) ${covFiled.toFixed(3)} · cov(label) ${covLabel.toFixed(3)}` +
        ` · ratio ${covLabel === 0 ? "inf" : (covFiled / covLabel).toFixed(2)}]`,
    );
  }

  console.log(failures === 0 ? `\nall ${cases.length} passed` : `\n${failures} failed`);
  process.exit(failures === 0 ? 0 : 1);
}

main();
