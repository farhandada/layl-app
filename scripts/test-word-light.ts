/**
 * Word by word, as served: every way a stored word list must be refused
 * rather than light the wrong word, and the lead and edit conversion of the
 * ones that pass (lib/word-light.ts, through lib/track-ayat.ts).
 *
 *   pnpm test:word-light
 *
 * Pure: the corpus off disk, no DB. Run with the react-server condition so
 * track-ayat's "server-only" loads.
 */
import { parseAyahTimeline } from "../lib/ayah-timeline";
import { timedAyat } from "../lib/track-ayat";
import { mergedGroups, mergedWords, reuseMeasured, storedWords, unlitEntries, wordEntries } from "../lib/word-times";
import {
  WORDS_VERSION,
  groupWords,
  leadWordStarts,
  parseWordGroups,
  parseWords,
  startsInEditedTime,
  wordAt,
  wordIndexAt,
} from "../lib/word-light";

let fail = 0;
const check = (label: string, ok: boolean, detail = "") => {
  if (!ok) fail++;
  console.log(`${ok ? "ok  " : "FAIL"}  ${label.padEnd(58)} ${detail}`);
};

// Ar-Rahman 13 is four words: فَبِأَيِّ ءَالَآءِ رَبِّكُمَا تُكَذِّبَانِ
const timings = [
  { ayah: 12, startSeconds: 40, endSeconds: 45, confidence: 1 },
  { ayah: 13, startSeconds: 46, endSeconds: 50.5, confidence: 1 },
  { ayah: 14, startSeconds: 51, endSeconds: 56, confidence: 1 },
];
const starts13 = [46.37, 47.14, 48.9, 49.87];
const row = (words: unknown, extra: Record<string, unknown> = {}) => ({
  version: 3,
  method: "forced",
  surahNumber: 55,
  firstAyah: 12,
  lastAyah: 14,
  coverage: 1,
  timings,
  words,
  wordsCheck: WORDS_VERSION,
  ...extra,
});
const served = (raw: unknown, editMap: unknown = null) => {
  const timeline = parseAyahTimeline(raw)!;
  return timedAyat(timeline, { editMap, durationSeconds: 100 });
};
const ayah13 = (raw: unknown, editMap: unknown = null) => served(raw, editMap).find((a) => a.ayah === 13);

console.log("=== stored, measured against these timings ===");
const good = ayah13(row([{ ayah: 13, at: 46, starts: starts13 }]));
check("words served", Boolean(good?.wordStarts), JSON.stringify(good?.wordStarts));
check("one per word of the text", good?.wordStarts?.length === good?.text.split(/\s+/).length);
check(
  "each served 0.12s early, as ayah starts are",
  Boolean(good?.wordStarts && good.wordStarts.slice(1).every((s, i) => Math.abs(s - (starts13[i + 1] - 0.12)) < 1e-6)),
);
check(
  "never ahead of the ayah as served",
  Boolean(good?.wordStarts && good.startSeconds <= good.wordStarts[0]),
  `${good?.startSeconds} <= ${good?.wordStarts?.[0]}`,
);
check("ayat without words light whole", served(row([{ ayah: 13, at: 46, starts: starts13 }])).filter((a) => a.wordStarts).length === 1);

console.log("\n=== refused: lit whole instead ===");
check("no words stored", !ayah13(row(undefined))?.wordStarts);
check("an older measurer's words", !ayah13({ ...row([{ ayah: 13, at: 46, starts: starts13 }]), wordsCheck: WORDS_VERSION - 1 })?.wordStarts);
check("ayah re-timed since (start moved 0.3s)", !ayah13(row([{ ayah: 13, at: 45.7, starts: starts13 }]))?.wordStarts);
check("word count isn't the text's", !ayah13(row([{ ayah: 13, at: 46, starts: starts13.slice(0, 3) }]))?.wordStarts);
check("starts out of order", !ayah13(row([{ ayah: 13, at: 46, starts: [46.37, 48.9, 47.14, 49.87] }]))?.wordStarts);
check("words for a different ayah", !ayah13(row([{ ayah: 14, at: 46, starts: starts13 }]))?.wordStarts);
// An edit that cuts between the second and third word: the ayah survives
// (it is longer than the cut) but lighting across the join would be wrong.
const cutInside = { version: 2, segments: [{ start: 0, end: 48, keep: true }, { start: 48, end: 48.5, keep: false }, { start: 48.5, end: 100, keep: true }], sourceDurationSeconds: 100 };
check("an edit cut between two of its words", !ayah13(row([{ ayah: 13, at: 46, starts: starts13 }]), cutInside)?.wordStarts);

console.log("\n=== edited time ===");
const cutBefore = { version: 2, segments: [{ start: 0, end: 10, keep: false }, { start: 10, end: 100, keep: true }], sourceDurationSeconds: 100 };
const moved = ayah13(row([{ ayah: 13, at: 46, starts: starts13 }]), cutBefore);
check(
  "a cut before the ayah moves every word with it",
  Boolean(moved?.wordStarts && Math.abs(moved.wordStarts[2] - (48.9 - 10 - 0.12)) < 1e-6),
  JSON.stringify(moved?.wordStarts),
);

console.log("\n=== a reciter going back inside the ayah ===");
// Said "fabi-ayyi ala'i rabbikuma", back to "ala'i", then to the end: four
// words, six starts. The shape of Maher's 55:33 (back to "in istata'tum").
const backStarts = [46.37, 47.14, 48.2, 48.9, 49.4, 49.87];
const backOrder = [0, 1, 2, 1, 2, 3];
const back = ayah13(row([{ ayah: 13, at: 46, starts: backStarts, order: backOrder }]));
check("served with its order", JSON.stringify(back?.wordOrder) === JSON.stringify(backOrder), JSON.stringify(back?.wordOrder));
check("a start per word said, not per word of the text", back?.wordStarts?.length === 6);
check("no order on an ayah said straight through", !good?.wordOrder);
const refusedOrder = (order: number[], starts = backStarts) =>
  !ayah13(row([{ ayah: 13, at: 46, starts, order }]))?.wordStarts;
check("refused: order and starts differ in length", refusedOrder([0, 1, 2, 3]));
check("refused: a word of the text never said", refusedOrder([0, 1, 2, 1, 2, 2]));
check("refused: a skip forward (a word lit unsaid)", refusedOrder([0, 2, 1, 2, 3, 3]));
check("refused: not starting on the first word", refusedOrder([1, 0, 1, 2, 3, 3]));
check("refused: not ending on the last word", refusedOrder([0, 1, 2, 3, 1, 2]));
check("refused: a word past the text", refusedOrder([0, 1, 2, 3, 4, 3]));
check("refused: order not a list", !ayah13(row([{ ayah: 13, at: 46, starts: backStarts, order: "0,1" }]))?.wordStarts);
check(
  "wordAt: start 4 lights the third word again",
  wordAt({ starts: backStarts, order: backOrder }, 4) === 2 && wordAt({ starts: starts13 }, 2) === 2,
);
const backCut = ayah13(row([{ ayah: 13, at: 46, starts: backStarts, order: backOrder }]), cutBefore);
check(
  "an edit before it moves every start, order kept",
  Boolean(backCut?.wordStarts?.length === 6 && JSON.stringify(backCut.wordOrder) === JSON.stringify(backOrder)),
);

console.log("\n=== words:measure --refused ===");
const tl = [
  { ayah: 12, startSeconds: 40 },
  { ayah: 13, startSeconds: 46 },
  { ayah: 14, startSeconds: 51.3 },
];
const stored = [
  { ayah: 12, at: 40, starts: [40.1] },
  { ayah: 14, at: 51, starts: [51.1] }, // ayah 14 re-timed 51 → 51.3 since
];
check(
  "unlit: the refused and the re-timed, not the lit",
  JSON.stringify(unlitEntries(tl, stored)) === "[[13,46],[14,51.3]]",
  JSON.stringify(unlitEntries(tl, stored)),
);
const merged = mergedWords(tl, stored, [{ ayah: 13, at: 46, starts: backStarts, order: backOrder }]);
check(
  "merged: lit kept, newly passed added, re-timed dropped",
  JSON.stringify(merged.map((w) => w.ayah)) === "[12,13]" && merged[1].order?.length === 6,
  JSON.stringify(merged.map((w) => [w.ayah, w.at])),
);

console.log("\n=== a pass running into its ayah: measured as served ===");
// Ayah 13 said once from 40s, then again from its own entry at 46s: the
// pass adjoins the entry, so withPasses serves one entry from 40s. Words
// measured on the raw entries were keyed at 46 and never lit (Dec 6 2026,
// `pnpm words:audit` "pass merged"). Whatever the measurer is given, it
// keys its words by those starts: every entry it is given must be one the
// server can light.
const passTimings = [
  { ayah: 12, startSeconds: 30, endSeconds: 35, confidence: 1 },
  { ayah: 13, startSeconds: 46, endSeconds: 50.5, confidence: 1 },
  { ayah: 14, startSeconds: 51, endSeconds: 56, confidence: 1 },
];
const passes = [{ ayah: 13, startSeconds: 40, endSeconds: 45.2, confidence: 1 }];
const given = wordEntries(passTimings, passes);
const keyed = given.map((e) => {
  if (e.ayah !== 13) return { ayah: e.ayah, at: e.startSeconds, starts: [e.startSeconds + 0.3] };
  // Said twice: four words, back, four words, across the whole span.
  const starts = [0, 1, 2, 3, 0, 1, 2, 3].map((_, i) => e.startSeconds + 0.3 + i * ((e.endSeconds - e.startSeconds - 1) / 8));
  return { ayah: 13, at: e.startSeconds, starts, order: [0, 1, 2, 3, 0, 1, 2, 3] };
});
const passRow = { ...row(keyed), timings: passTimings, passes, breaksCheck: 2, breaks: [] };
const served13 = served(passRow).filter((a) => a.ayah === 13);
check("one entry for the ayah said twice", served13.length === 1 && given.filter((e) => e.ayah === 13).length === 1);
check(
  "the words measured on it are served",
  Boolean(served13[0]?.wordStarts && served13[0].wordOrder?.length === 8),
  JSON.stringify(given.filter((e) => e.ayah === 13)),
);
check("unlit counts it as measured", unlitEntries(given, keyed).every(([a]) => a !== 13));

console.log("\n=== pieces ===");
check("parseWords: none without the stamp", parseWords({ words: [{ ayah: 1, at: 0, starts: [1] }] }) === null);
check("startsInEditedTime: unedited is a copy", JSON.stringify(startsInEditedTime([1, 2], null)) === "[1,2]");
check("leadWordStarts: keeps 50ms between words", JSON.stringify(leadWordStarts([10, 10.06], 9.9, 0.12)) === "[9.9,9.95]");
check("wordIndexAt: before the first word", wordIndexAt([1, 2, 3], 0.5) === -1);
check("wordIndexAt: on a start", wordIndexAt([1, 2, 3], 2) === 1);
check("wordIndexAt: after the last", wordIndexAt([1, 2, 3], 9) === 2);

// A rerun after some of a row was written: what was read answers for fewer.
{
  const result = {
    ayat: [{ ayah: 13, at: 46, starts: starts13 }],
    checked: 3,
    passed: 1,
  };
  const cached = { only: [[12, 40], [13, 46], [14, 51]] as [number, number][], result };
  const fewer = reuseMeasured(cached, [[12, 40], [14, 51]]);
  check("a subset of what was read is reused", fewer !== null && fewer.checked === 2 && fewer.passed === 0);
  const same = reuseMeasured(cached, [[13, 46]]);
  check("its passing entry comes with it", same?.passed === 1 && same.ayat[0].ayah === 13);
  check("an entry not read then is read again", reuseMeasured(cached, [[12, 40], [15, 60]]) === null);
  check("an entry re-timed since is read again", reuseMeasured(cached, [[13, 46.5]]) === null);
}

console.log("\n=== an ayah lit in part (the owner, Dec 14 2026) ===");
{
  // Ar-Rahman 13, its two middle words not proven: lit with the first.
  const part = { ayah: 13, at: 46, starts: [46.37, 49.87], first: [0, 3] };
  const got = ayah13(row([], { wordGroups: [part] }));
  check("groups served", Boolean(got?.groupStarts), JSON.stringify([got?.groupStarts, got?.groupFirst]));
  check("never as words: Discover counts only an ayah lit all the way", got?.wordStarts === undefined);
  check("served 0.12s early, as word starts are", Math.abs((got?.groupStarts?.[1] ?? 0) - (49.87 - 0.12)) < 1e-6);
  check("the first group lights words 0 to 2", String(groupWords(part.first, 0, 4)) === "0,2");
  check("the last lights to the ayah's end", String(groupWords(part.first, 1, 4)) === "3,3");
  const both = ayah13(row([{ ayah: 13, at: 46, starts: starts13 }], { wordGroups: [part] }));
  check("every word proven wins over a part", Boolean(both?.wordStarts) && both?.groupStarts === undefined);
  check("re-timed since: lit whole", ayah13(row([], { wordGroups: [{ ...part, at: 46.4 }] }))?.groupStarts === undefined);
  check("another measurer's: lit whole", ayah13(row([], { wordGroups: [part], wordsCheck: WORDS_VERSION + 1 }))?.groupStarts === undefined);
  const bad = (g: Record<string, unknown>) => parseWordGroups(row([], { wordGroups: [{ ...part, ...g }] })).length === 0;
  check("one group is the ayah whole: not stored", bad({ starts: [46.37], first: [0] }));
  check("not from the first word: refused", bad({ first: [1, 3] }));
  check("groups out of order: refused", bad({ starts: [46.37, 49.87, 49.9], first: [0, 3, 2] }));
  check("starts out of order: refused", bad({ starts: [49.87, 46.37] }));
  check("more starts than groups: refused", bad({ starts: [46.37, 47, 49.87] }));
  check("a group past the text's last word: lit whole", ayah13(row([], { wordGroups: [{ ...part, first: [0, 4] }] }))?.groupStarts === undefined);
  const cut = ayah13(row([], { wordGroups: [part] }), cutInside);
  check("an edit cut between its starts: lit whole", cut?.groupStarts === undefined);

  const tl = timings.map((t) => ({ ayah: t.ayah, startSeconds: t.startSeconds }));
  const old12 = { ayah: 12, at: 40, starts: [40.2, 43], first: [0, 2] };
  const old13 = { ayah: 13, at: 46, starts: [46.37, 49.5], first: [0, 2] };
  const m1 = mergedGroups(tl, [], [old12, old13], [part], [[13, 46]]);
  check("read again: the new part takes the old one's place", m1.length === 2 && m1[1].starts[1] === 49.87);
  check("not read: kept", m1[0] === old12);
  check("read again and nothing proven now: dropped", mergedGroups(tl, [], [old12, old13], [], [[13, 46]]).length === 1);
  check("now lit all the way: its part goes", mergedGroups(tl, [{ ayah: 13, at: 46, starts: starts13 }], [old13], [], [[13, 46]]).length === 0);
  check("re-timed since: its part goes", mergedGroups([{ ayah: 13, startSeconds: 46.4 }], [], [old13], [], []).length === 0);
  check("a full measuring writes its parts, or none", storedWords({ ayat: [], checked: 1, passed: 0 }).wordGroups.length === 0 && storedWords({ ayat: [], checked: 1, passed: 0, parts: [part] }).wordGroups.length === 1);
  check("a guess is kept marked", parseWordGroups(row([], { wordGroups: [{ ...part, guess: true }] }))[0]?.guess === true && parseWordGroups(row([], { wordGroups: [part] }))[0]?.guess === undefined);
  check("a partly lit ayah is still read by --refused", unlitEntries(tl, []).some(([a]) => a === 13));
}

if (fail) {
  console.log(`\n${fail} failed`);
  process.exit(1);
}
console.log("\nall passed");
