import {
  editMapWithin, editedDuration, excludeWhere, isNoOp, keepRanges, parseEditMap, splitAt, removeSplitAt,
  splitPoints, toEditedTime, toOriginalTime, wholeTrack, type EditMap, type Segment,
} from "../lib/edit-map";

const D = 100;
const show = (r: { start: number; end: number }[]) =>
  r.length ? r.map((x) => `${x.start}–${x.end}`).join("  ") : "(nothing)";
const asMap = (segments: Segment[]): EditMap => ({ version: 2, segments, sourceDurationSeconds: D });

let fail = 0;
const check = (label: string, got: string, want: string) => {
  const ok = got === want; if (!ok) fail++;
  console.log(`${ok ? "ok  " : "FAIL"}  ${label.padEnd(38)} ${got}${ok ? "" : `   want: ${want}`}`);
};

console.log("=== v1 records must read forward identically ===");
// Same cases the original keepRanges was verified against.
const v1cases: [string, Record<string, unknown>, string][] = [
  ["untouched",               { version:1, trimStart:null, trimEnd:null, cuts:[], sourceDurationSeconds:D }, "0–100"],
  ["trim front",              { version:1, trimStart:10, trimEnd:null, cuts:[], sourceDurationSeconds:D }, "10–100"],
  ["trim end",                { version:1, trimStart:null, trimEnd:90, cuts:[], sourceDurationSeconds:D }, "0–90"],
  ["trim both",               { version:1, trimStart:10, trimEnd:90, cuts:[], sourceDurationSeconds:D }, "10–90"],
  ["one internal cut",        { version:1, trimStart:null, trimEnd:null, cuts:[{start:40,end:50}], sourceDurationSeconds:D }, "0–40  50–100"],
  ["two internal cuts",       { version:1, trimStart:null, trimEnd:null, cuts:[{start:20,end:30},{start:60,end:70}], sourceDurationSeconds:D }, "0–20  30–60  70–100"],
  ["cut straddles trimStart", { version:1, trimStart:25, trimEnd:null, cuts:[{start:20,end:30}], sourceDurationSeconds:D }, "30–100"],
  ["cut straddles trimEnd",   { version:1, trimStart:null, trimEnd:75, cuts:[{start:70,end:80}], sourceDurationSeconds:D }, "0–70"],
  ["trim + cut together",     { version:1, trimStart:10, trimEnd:90, cuts:[{start:40,end:50}], sourceDurationSeconds:D }, "10–40  50–90"],
  ["cut covers everything",   { version:1, trimStart:null, trimEnd:null, cuts:[{start:0,end:100}], sourceDurationSeconds:D }, "(nothing)"],
];
for (const [label, raw, want] of v1cases) check(label, show(keepRanges(parseEditMap(raw), D)), want);

console.log("\n=== segments model ===");
check("whole track",        show(keepRanges(asMap(wholeTrack(D)), D)), "0–100");
let segs = wholeTrack(D);
segs = splitAt(segs, 40);
check("split at 40 changes nothing", show(keepRanges(asMap(segs), D)), "0–100");
check("  -> split points", splitPoints(segs).join(","), "40");
segs = splitAt(segs, 60);
check("split at 60 too",   show(keepRanges(asMap(segs), D)), "0–100");
segs = segs.map((s) => (s.start === 40 ? { ...s, keep: false } : s));
check("discard middle",    show(keepRanges(asMap(segs), D)), "0–40  60–100");
check("  -> kept duration", String(editedDuration(asMap(segs), D)), "80");
segs = segs.map((s) => (s.start === 40 ? { ...s, keep: true } : s));
check("bring it back",     show(keepRanges(asMap(segs), D)), "0–100");
check("  -> merged to one range", String(keepRanges(asMap(segs), D).length), "1");
segs = removeSplitAt(segs, 40);
check("remove split at 40", splitPoints(segs).join(","), "60");

console.log("\n=== exclusion (delete + Fatihah chip share this path) ===");
{
  const base = splitAt(splitAt(wholeTrack(D), 40), 60);   // 0–40 | 40–60 | 60–100

  // Delete: the selected piece, matched by its start offset.
  const deleted = excludeWhere(base, (s) => Math.abs(s.start - 40) < 1e-6);
  check("delete middle piece", show(keepRanges(asMap(deleted), D)), "0–40  60–100");
  check("  -> boundaries survive", splitPoints(deleted).join(","), "40,60");
  check("  -> kept duration", String(editedDuration(asMap(deleted), D)), "80");

  // Fatihah chip: split at the boundary, then exclude everything before it.
  const leadIn = excludeWhere(splitAt(wholeTrack(D), 42.5), (s) => s.end <= 42.5 + 1e-6);
  check("chip cuts the lead-in", show(keepRanges(asMap(leadIn), D)), "42.5–100");
  check("  -> kept duration", String(editedDuration(asMap(leadIn), D)), "57.5");

  // Same array back when nothing matched, so callers can compare by reference.
  check("no match returns same ref", String(excludeWhere(base, () => false) === base), "true");
  check("already-excluded is a no-op", String(excludeWhere(deleted, (s) => s.start === 40) === deleted), "true");

  // Deleting every piece is allowed here; the save route is what refuses it.
  const none = excludeWhere(base, () => true);
  check("delete everything", show(keepRanges(asMap(none), D)), "(nothing)");
}

console.log("\n=== collapsed timeline mapping ===");
{
  // 0–20 kept, 20–40 gone, 40–100 kept  ->  80s of edited audio.
  const segs = [
    { start: 0,  end: 20,  keep: true },
    { start: 20, end: 40,  keep: false },
    { start: 40, end: 100, keep: true },
  ];
  const r = keepRanges(asMap(segs), D);
  const fwd = (t: number) => String(Number(toEditedTime(r, t).toFixed(4)));
  const back = (t: number) => String(Number(toOriginalTime(r, t).toFixed(4)));

  check("original 0 -> edited",    fwd(0),   "0");
  check("original 10 -> edited",   fwd(10),  "10");
  check("original 20 (gap edge)",  fwd(20),  "20");
  check("original 30 (in a gap)",  fwd(30),  "20");   // reports where playback resumes
  check("original 40 -> edited",   fwd(40),  "20");
  check("original 70 -> edited",   fwd(70),  "50");
  check("original 100 -> edited",  fwd(100), "80");

  check("edited 0 -> original",    back(0),   "0");
  check("edited 20 -> original",   back(20),  "40");  // straight over the gap
  check("edited 50 -> original",   back(50),  "70");
  check("edited 80 -> original",   back(80),  "100");
  check("edited past the end",     back(999), "100");
  check("edited negative clamps",  back(-5),  "0");

  // Round trip has to be exact for every kept offset, or the playhead drifts.
  const kept = [0, 5, 19.9, 40, 55.5, 99.9, 100];
  const drift = kept.map((t) => Math.abs(toOriginalTime(r, toEditedTime(r, t)) - t));
  check("round trip is lossless", String(Math.max(...drift) < 1e-9), "true");

  // Nothing kept: every position collapses to zero rather than throwing.
  const empty = keepRanges(asMap(wholeTrack(D).map((s) => ({ ...s, keep: false }))), D);
  check("no kept audio -> edited", String(toEditedTime(empty, 50)), "0");
  check("no kept audio -> original", String(toOriginalTime(empty, 50)), "0");

  // An untouched track maps to itself, so the collapsed view is a no-op there.
  const whole = keepRanges(asMap(wholeTrack(D)), D);
  check("untouched maps to itself", String(toEditedTime(whole, 42) === 42 && toOriginalTime(whole, 42) === 42), "true");
}

console.log("\n=== guards ===");
check("split too close to edge ignored", splitPoints(splitAt(wholeTrack(D), 0.1)).join(",") || "(none)", "(none)");
check("split outside a segment ignored", splitPoints(splitAt(wholeTrack(D), 200)).join(",") || "(none)", "(none)");
const allOff = wholeTrack(D).map((s) => ({ ...s, keep: false }));
check("everything discarded", show(keepRanges(asMap(allOff), D)), "(nothing)");
check("garbage map", show(keepRanges(parseEditMap({ nonsense: true }), D)), "0–100");

console.log("\n=== a piece of a split ===");
{
  // 0-100 with 30-40 and 70-80 removed; render is 80s long. A cut at edited
  // 50 is original 60, so the pieces are original 0-60 and 60-100.
  const map = asMap([
    { start: 0, end: 30, keep: true },
    { start: 30, end: 40, keep: false },
    { start: 40, end: 70, keep: true },
    { start: 70, end: 80, keep: false },
    { start: 80, end: 100, keep: true },
  ]);
  const ranges = keepRanges(map, D);
  const cut = toOriginalTime(ranges, 50);
  check("edited cut -> original", String(cut), "60");
  const first = editMapWithin(map, D, 0, cut);
  const second = editMapWithin(map, D, cut, D);
  check("first piece keeps", show(keepRanges(first, cut)), "0–30  40–60");
  check("second piece keeps", show(keepRanges(second, D - cut)), "0–10  20–40");
  check("second piece re-based", String(second.sourceDurationSeconds), "40");
  check(
    "pieces add up to the render",
    String(editedDuration(first, cut) + editedDuration(second, D - cut)),
    String(editedDuration(map, D)),
  );
  // A cut exactly at a removed stretch's end hands the stretch to the piece
  // before it, so neither piece opens on audio that was taken out.
  const atGap = toOriginalTime(ranges, 30);
  check("cut at a removed stretch", String(atGap), "40");
  check("  -> earlier piece ends removed", show(keepRanges(editMapWithin(map, D, 0, atGap), atGap)), "0–30");
  // An untouched track's piece is untouched.
  check("untouched piece", String(isNoOp(editMapWithin(asMap([]), D, 20, 50))), "true");
}

console.log(fail === 0 ? "\nAll pass." : `\n${fail} FAILING`);
// Non-zero on failure so this is usable as a real check, not just a printout.
process.exitCode = fail === 0 ? 0 : 1;
