import {
  editedDuration, keepRanges, parseEditMap, splitAt, removeSplitAt,
  splitPoints, wholeTrack, type EditMap, type Segment,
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

console.log("\n=== guards ===");
check("split too close to edge ignored", splitPoints(splitAt(wholeTrack(D), 0.1)).join(",") || "(none)", "(none)");
check("split outside a segment ignored", splitPoints(splitAt(wholeTrack(D), 200)).join(",") || "(none)", "(none)");
const allOff = wholeTrack(D).map((s) => ({ ...s, keep: false }));
check("everything discarded", show(keepRanges(asMap(allOff), D)), "(nothing)");
check("garbage map", show(keepRanges(parseEditMap({ nonsense: true }), D)), "0–100");

console.log(fail === 0 ? "\nAll pass." : `\n${fail} FAILING`);
// Non-zero on failure so this is usable as a real check, not just a printout.
process.exitCode = fail === 0 ? 0 : 1;
