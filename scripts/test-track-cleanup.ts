/**
 * Covers lib/track-cleanup.ts — the "take out what isn't the surah" planner.
 *
 * The cases that matter are the defaults, not the arithmetic: what arrives
 * ticked is what a tap on "Remove" will actually delete, and the whole reason
 * this file exists is that the old lead-in suggestion silently under-removed
 * (one Fatihah of three) while an over-eager rule would silently delete real
 * recitation. Every case says why it's here.
 *
 * The numbers in the "real recording" case are measured, not invented: they're
 * what findSections and the silence scan report for the 27:10 Abualnaja
 * Al-Baqarah in the library.
 */
import {
  MIN_GAP_SECONDS,
  applyCleanup,
  cleanupSeconds,
  piecesRemoved,
  planCleanup,
  type CleanupPiece,
  type CleanupSection,
} from "../lib/track-cleanup";
import { keepRanges, wholeTrack, type Segment } from "../lib/edit-map";
import { MAX_FATIHAH_SECONDS } from "../lib/surahs";

let failures = 0;

function check(label: string, got: unknown, want: unknown) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) failures++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}`);
  if (!ok) {
    console.log(`        got  ${JSON.stringify(got)}`);
    console.log(`        want ${JSON.stringify(want)}`);
  }
}

const section = (
  surahNumber: number,
  surahName: string,
  startSeconds: number,
  endSeconds: number | null,
  confidence = 1,
): CleanupSection => ({ surahNumber, surahName, startSeconds, endSeconds, confidence });

const shape = (pieces: CleanupPiece[]) =>
  pieces.map((p) => `${p.kind}${p.removeByDefault ? "*" : ""} ${p.start}-${p.end}`);

// ---------------------------------------------------------------------------
// 1. The failure this file was written for: three rakahs, three Fatihahs.
//    The suggestion it replaces offered only the one at 0:00, which is why a
//    cleaned-up track still had Al-Fatihah in the middle of it.
// ---------------------------------------------------------------------------
{
  const sections = [
    section(1, "Al-Fatihah", 0, 69),
    section(2, "Al-Baqarah", 69, 403),
    section(1, "Al-Fatihah", 403, 457),
    section(2, "Al-Baqarah", 457, 687),
    section(1, "Al-Fatihah", 687, 842),
    section(2, "Al-Baqarah", 842, null),
  ];
  // As the route sends them: the third section's own end is 842 (14:02), which
  // is 155s and wrong — the Fatihah ends at 12:29. tightenFatihahEnd pulls it
  // back to 749 before it ever reaches here. Case 7 covers what happens when
  // that correction can't be made.
  const fatihahRanges = [
    { startSeconds: 0, endSeconds: 69 },
    { startSeconds: 403, endSeconds: 457 },
    { startSeconds: 687, endSeconds: 749 },
  ];

  const pieces = planCleanup({
    sections,
    fatihahRanges,
    gaps: [],
    durationSeconds: 1630,
    surahNumber: 2,
  });

  check(
    "every Fatihah is offered, not just the lead-in",
    shape(pieces),
    ["fatihah* 0-69", "fatihah* 403-457", "fatihah* 687-749"],
  );

  // What's left has to be the surah, in order, with the rakahs joined.
  const ticked = pieces.filter((p) => p.removeByDefault);
  const segments = applyCleanup(wholeTrack(1630), ticked);
  const kept = keepRanges({ version: 2, segments, sourceDurationSeconds: 1630 }, 1630);
  check(
    "what survives is the three Baqarah stretches",
    kept,
    [
      { start: 69, end: 403 },
      { start: 457, end: 687 },
      { start: 749, end: 1630 },
    ],
  );
  check("removed length adds up", cleanupSeconds(ticked), 69 + 54 + 62);
}

// ---------------------------------------------------------------------------
// 2. Defaults. This is the settled decision from the standing rule that a
//    confident guess is worse than nothing — here the guess would delete
//    audio, so only what's demonstrably not the surah arrives ticked.
// ---------------------------------------------------------------------------
{
  const pieces = planCleanup({
    sections: [
      section(1, "Al-Fatihah", 0, 60),
      section(2, "Al-Baqarah", 60, 400),
      // A whole other surah in the same recording, running to the end.
      section(36, "Ya-Sin", 460, null),
    ],
    fatihahRanges: [{ startSeconds: 0, endSeconds: 60 }],
    gaps: [{ start: 200, end: 210 }],
    durationSeconds: 900,
    surahNumber: 2,
  });

  check("Fatihah ticked, other surah listed but not ticked", shape(pieces), [
    "fatihah* 0-60",
    "gap* 200-210",
    // 400-460 is a stretch no section claimed. It borders Ya-Sin, and the two
    // must stay separate rows — they'd be answered differently.
    "unidentified 400-460",
    "other-surah 460-900",
  ]);
}

// ---------------------------------------------------------------------------
// 3. Silence. Long gaps are ticked; the breath between two ayat is not even
//    listed, or the sheet is unreadable on a phone. Swept across the floor.
// ---------------------------------------------------------------------------
{
  const base = {
    sections: [section(2, "Al-Baqarah", 0, null)],
    fatihahRanges: [],
    durationSeconds: 600,
    surahNumber: 2,
  };

  for (const [length, expected] of [
    [MIN_GAP_SECONDS - 0.1, 0],
    [MIN_GAP_SECONDS, 1],
    [MIN_GAP_SECONDS + 0.1, 1],
  ] as const) {
    const pieces = planCleanup({
      ...base,
      gaps: [{ start: 100, end: 100 + length }],
    });
    check(`a ${length}s gap yields ${expected} piece(s)`, pieces.length, expected);
  }

  // The breaths on the real recording, none of which should show up.
  const breaths = [2.7, 2.1, 3.4, 3.3, 2.6, 2.9, 4.0, 3.7, 2.2, 3.2, 5.7, 4.1].map(
    (d, i) => ({ start: 50 + i * 20, end: 50 + i * 20 + d }),
  );
  check(
    "12 real between-ayah pauses are all left alone",
    planCleanup({ ...base, gaps: breaths }).length,
    0,
  );
}

// ---------------------------------------------------------------------------
// 4. A gap at a Fatihah's edge is swallowed by it rather than listed beside
//    it. Otherwise removing the Fatihah leaves the pause that followed it, and
//    the seam is exactly what you'd hear.
// ---------------------------------------------------------------------------
{
  const pieces = planCleanup({
    sections: [section(1, "Al-Fatihah", 0, 57), section(2, "Al-Baqarah", 57, null)],
    fatihahRanges: [{ startSeconds: 0, endSeconds: 57 }],
    // Measured: the 12.1s pause at 0:57 on the real recording, sitting right
    // on the seam the transcript reported.
    gaps: [{ start: 57, end: 69.1 }],
    durationSeconds: 1630,
    surahNumber: 2,
  });

  check("the pause after the Fatihah is absorbed into it", shape(pieces), [
    "fatihah* 0-69.1",
  ]);
}

// ---------------------------------------------------------------------------
// 5. Guards.
// ---------------------------------------------------------------------------
{
  check(
    "a track filed as Al-Fatihah is left alone — it's the subject, not padding",
    planCleanup({
      sections: [section(1, "Al-Fatihah", 0, null)],
      fatihahRanges: [{ startSeconds: 0, endSeconds: 48 }],
      gaps: [],
      durationSeconds: 48,
      surahNumber: 1,
    }),
    [],
  );

  check(
    "with no surah on the track, only Fatihah and silence can be reasoned about",
    shape(
      planCleanup({
        sections: [section(36, "Ya-Sin", 0, null)],
        fatihahRanges: [{ startSeconds: 0, endSeconds: 40 }],
        gaps: [{ start: 500, end: 510 }],
        durationSeconds: 900,
        surahNumber: null,
      }),
    ),
    ["fatihah* 0-40", "gap* 500-510"],
  );

  check(
    "nothing detected means nothing offered",
    planCleanup({
      sections: [],
      fatihahRanges: [],
      gaps: [],
      durationSeconds: 600,
      surahNumber: 2,
    }),
    // The whole recording is one unidentified hole, which is honest: with no
    // transcript there is nothing to say it isn't the surah.
    [{ start: 0, end: 600, kind: "unidentified", label: "Not recitation", removeByDefault: false }],
  );
}

// ---------------------------------------------------------------------------
// 6. applyCleanup respects the contract the reducer depends on: an array
//    returned by reference means "nothing happened", and no undo step.
// ---------------------------------------------------------------------------
{
  const segments = wholeTrack(600);
  check("no pieces is not an edit", applyCleanup(segments, []) === segments, true);

  const already: Segment[] = [
    { start: 0, end: 60, keep: false },
    { start: 60, end: 600, keep: true },
  ];
  check(
    "re-applying a cut already made is not an edit",
    applyCleanup(already, [
      { start: 0, end: 60, kind: "fatihah", label: "Al-Fatihah", removeByDefault: true },
    ]) === already,
    true,
  );

  // A piece landing inside an already-excluded stretch shouldn't resurrect it.
  const applied = applyCleanup(already, [
    { start: 100, end: 160, kind: "gap", label: "Silence", removeByDefault: true },
  ]);
  check(
    "an added cut leaves the earlier one alone",
    keepRanges({ version: 2, segments: applied, sourceDurationSeconds: 600 }, 600),
    [
      { start: 60, end: 100 },
      { start: 160, end: 600 },
    ],
  );
}

// ---------------------------------------------------------------------------
// 7. The bound on a Fatihah's *boundary*. This is the case that nearly shipped
//    a 93-second deletion of Al-Baqarah 2:25-27: findSections reported the
//    third rakah's Fatihah as 11:27-14:02 when it actually ended at 12:29, and
//    the piece arrived ticked. The server tightens what it can from the
//    transcript; anything still over the bound must not arrive ticked.
// ---------------------------------------------------------------------------
{
  const base = {
    sections: [section(2, "Al-Baqarah", 0, null)],
    gaps: [],
    durationSeconds: 1630,
    surahNumber: 2,
  };

  // Sweep the bound, so where it flips is visible rather than asserted.
  for (const length of [
    MAX_FATIHAH_SECONDS - 1,
    MAX_FATIHAH_SECONDS,
    MAX_FATIHAH_SECONDS + 1,
  ]) {
    const [piece] = planCleanup({
      ...base,
      fatihahRanges: [{ startSeconds: 100, endSeconds: 100 + length }],
    });
    const ticked = length <= MAX_FATIHAH_SECONDS;
    check(
      `a ${length}s Fatihah is ${ticked ? "ticked" : "held back"}`,
      [piece.kind, piece.removeByDefault],
      [ticked ? "fatihah" : "long-fatihah", ticked],
    );
  }

  // The four measured spans from the real recording: three real, one bad.
  const measured = planCleanup({
    ...base,
    fatihahRanges: [
      { startSeconds: 0, endSeconds: 69.6 },
      { startSeconds: 403.56, endSeconds: 457.56 },
      { startSeconds: 687.56, endSeconds: 842.56 },
    ],
  });
  check(
    "the 155s mislabelled section is the only one not ticked",
    measured.filter((p) => p.kind === "fatihah").length,
    2,
  );
  check(
    "and it is still listed, so it can be checked",
    measured.some((p) => p.kind === "long-fatihah" && p.start === 687.56),
    true,
  );
}

// ---------------------------------------------------------------------------
// 8. piecesRemoved drives whether the suggestion is still offered, so it has
//    to answer for the state the segments are actually in — the version that
//    latched a flag instead left undo restoring the audio but not the offer.
// ---------------------------------------------------------------------------
{
  const pieces: CleanupPiece[] = [
    { start: 0, end: 60, kind: "fatihah", label: "Al-Fatihah", removeByDefault: true },
    { start: 400, end: 460, kind: "fatihah", label: "Al-Fatihah", removeByDefault: true },
  ];
  const before = wholeTrack(1000);
  const after = applyCleanup(before, pieces);

  check("not removed before applying", piecesRemoved(before, pieces), false);
  check("removed after applying", piecesRemoved(after, pieces), true);
  check("undo puts the offer back", piecesRemoved(before, pieces), false);
  check(
    "one of two still counts as not removed",
    piecesRemoved(applyCleanup(before, [pieces[0]]), pieces),
    false,
  );
  check("nothing ticked is never 'already removed'", piecesRemoved(after, []), false);
}

console.log(failures === 0 ? "\nall passed" : `\n${failures} failed`);
process.exit(failures === 0 ? 0 : 1);
