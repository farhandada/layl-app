/**
 * Skip breaks (lib/gap-skip.ts, lib/break-check.ts), without audio.
 *
 * Mostly the refusals: every case where a gap in the timeline is recitation
 * the timeline does not show — an ayah recited a second time, a start timed
 * late, a Basmala — and so must be played. Skipping a break is the
 * convenience; never skipping an ayah is the requirement.
 *
 * Two halves. The first is the rules on made-up times. The second is
 * **real**: scripts/fixtures/breaks-heard.json holds the words the CTC model
 * measured round stretches of real recordings on Nov 21 2026, each with what
 * a person-checked transcript said was there, and they go through the same
 * `breaksIn` the checker calls. So a change to the rule, or to the Fatihah
 * finder under it, is tried against the twelve repeats that the first
 * version of this feature skipped, with no audio and no model.
 * (`BREAKS_KEEP_WORDS=<dir> pnpm breaks:check …` is how a new case is kept.)
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { breaksIn } from "../lib/break-check";
import {
  breakCandidates,
  clearOfAyat,
  confirmBreaks,
  gapSkipTarget,
  LAND_BEFORE_SECONDS,
  MIN_BREAK_SECONDS,
  MIN_QUIET_SECONDS,
  quietBreakBar,
  type BreakCandidate,
  type GapAyah,
} from "../lib/gap-skip";
import type { CtcWord } from "../lib/measured-words";

const a = (ayah: number, start: number, end: number): GapAyah => ({ ayah, startSeconds: start, endSeconds: end });
const w = (start: number, end: number) => ({ startSeconds: start, endSeconds: end });

let failures = 0;
function check(name: string, ok: boolean, detail = "") {
  if (!ok) failures++;
  console.log(`${ok ? "ok  " : "FAIL"}  ${name}${ok ? "" : ` — ${detail}`}`);
}
const same = (x: number, y: number) => Math.abs(x - y) < 1e-6;
const spans = (list: { startSeconds: number; endSeconds: number }[]) =>
  list.map((b) => `${b.startSeconds.toFixed(1)}–${b.endSeconds.toFixed(1)}`).join(", ") || "none";

// ---- where to look ---------------------------------------------------------
const rakah = [a(9, 80, 90), a(10, 90, 100), a(11, 160, 170), a(12, 170, 180)];
{
  const c = breakCandidates(rakah, 180);
  check("a gap between ayah n and n+1 is a candidate", c.length === 1 && c[0].where === "between" && same(c[0].startSeconds, 100) && same(c[0].endSeconds, 160), spans(c));
}
for (const len of [MIN_BREAK_SECONDS - 0.1, MIN_BREAK_SECONDS, MIN_BREAK_SECONDS + 0.1]) {
  const c = breakCandidates([a(1, 0, 10), a(2, 10 + len, 20 + len)], 20 + len);
  check(`a gap of ${len.toFixed(1)}s ${len >= MIN_BREAK_SECONDS ? "is" : "is not"} looked at`, c.length === (len >= MIN_BREAK_SECONDS ? 1 : 0), spans(c));
}
check("ayah 10 then ayah 14: the gap may hold 11-13, not looked at", breakCandidates([a(10, 90, 100), a(14, 160, 170)], 170).length === 0);
check("ayah 5 then ayah 1 again: a new pass, looked at", breakCandidates([a(5, 40, 50), a(1, 90, 100)], 100).length === 1);
check("a lead-in before ayah 1 is looked at", breakCandidates([a(1, 30, 40), a(2, 40, 50)], 50)[0]?.where === "opening");
check("a timeline starting at ayah 7 lost its opening: not looked at", breakCandidates([a(7, 30, 40), a(8, 40, 50)], 50).length === 0);
check("the end is looked at", breakCandidates([a(6, 30, 40), a(7, 40, 50)], 65)[0]?.where === "ending");
check(
  "a header that runs past the audio makes no ending: the length is the decoded one",
  // Maher Al Meaqli's Al-Insan: last ayah ends 298.4, audio is 300.6s, header says 448.6.
  breakCandidates([a(30, 270, 284.6), a(31, 284.6, 298.4)], 300.6).length === 0 &&
    breakCandidates([a(30, 270, 284.6), a(31, 284.6, 298.4)], 448.6).length === 1,
);

// ---- what the words say ----------------------------------------------------
const between: BreakCandidate = { startSeconds: 100, endSeconds: 160, where: "between" };
{
  const quiet = confirmBreaks(between, [w(95, 99.8), w(160.2, 161)], [w(95, 99.9), w(160.1, 175)], []);
  check("no words at all: the whole gap, to just before the next ayah", quiet.length === 1 && same(quiet[0].startSeconds, 100) && same(quiet[0].endSeconds, 160 - LAND_BEFORE_SECONDS) && quiet[0].holds === "quiet", spans(quiet));

  const dense = Array.from({ length: 20 }, (_, i) => w(101 + i * 2.9, 103 + i * 2.9));
  check("words all through it and no Fatihah: nothing", confirmBreaks(between, dense, dense, []).length === 0);

  // What the first version got wrong. Maher Al Meaqli says Al-Ma'idah 29
  // twice inside one of the model's windows, and the model wrote it once: no
  // words for 12 seconds of an ayah at full voice. The level says otherwise.
  check(
    "no words, but as loud as recitation: nothing (a repeat the model left out)",
    confirmBreaks(between, [w(95, 99.8), w(160.2, 161)], [w(95, 175)], []).length === 0,
  );
  const partLoud = confirmBreaks(between, [], [w(100, 112)], []);
  check("sound, then quiet: only the quiet", partLoud.length === 1 && same(partLoud[0].startSeconds, 112), spans(partLoud));
  check(
    "a click is not a voice",
    confirmBreaks(between, [], [w(130, 130.1)], []).length === 1,
  );

  const fatihah = [{ startSeconds: 104, endSeconds: 150 }];
  const inIt = Array.from({ length: 20 }, (_, i) => w(104.5 + i * 2.2, 106 + i * 2.2));
  // The Fatihah is as loud as the surah: its sound is its own, and a held
  // last syllable running half a second past its last word is too.
  const itsSound = [w(104, 150.5)];
  const whole = confirmBreaks(between, inIt, itsSound, fatihah);
  check("an Al-Fatihah fills it: skipped whole, and called one", whole.length === 1 && whole[0].holds === "fatihah" && same(whole[0].endSeconds, 160 - LAND_BEFORE_SECONDS), spans(whole));

  // The next ayah's first words inside the gap: its stored start is late.
  const late = confirmBreaks(between, [...inIt, w(152, 153), w(153.2, 154), w(154.5, 156)], [...itsSound, w(152, 160)], fatihah);
  check("the next ayah's opening inside the gap ends the break before it", late.length === 1 && same(late[0].endSeconds, 152 - LAND_BEFORE_SECONDS), spans(late));

  // A second recitation of the ayah before the Fatihah: only what follows it.
  const repeatThen = confirmBreaks({ ...between, endSeconds: 200 }, [w(101, 103), w(103.5, 108), ...inIt.map((x) => w(x.startSeconds + 20, x.endSeconds + 20))], [w(101, 108), w(124, 170.4)], [{ startSeconds: 124, endSeconds: 170 }]);
  check("words, then a Fatihah: the break starts after the words", repeatThen.length === 1 && same(repeatThen[0].startSeconds, 108), spans(repeatThen));

  const one = confirmBreaks(between, [w(128, 129)], [], []);
  check("one unexplained word in the middle splits it, and it is not skipped over", one.length === 2 && same(one[0].endSeconds, 128 - LAND_BEFORE_SECONDS) && same(one[1].startSeconds, 129), spans(one));

  const short = confirmBreaks(between, [w(108, 109), w(117, 118), w(126, 127), w(135, 136), w(144, 145), w(153, 154)], [], []);
  check("pieces under ten seconds are pauses, none kept", short.length === 0, spans(short));

  const ending = confirmBreaks({ startSeconds: 300, endSeconds: 320, where: "ending" }, [w(295, 299.9)], [w(290, 299.95)], []);
  check("trailing silence runs to the very end", ending.length === 1 && same(ending[0].endSeconds, 320), spans(ending));
}

// ---- a reciter whose pauses run long ---------------------------------------
{
  // Mustafa Ismail's mujawwad Al-Qiyamah, Nov 22 2026: pauses of 2s and over
  // median 8.1s, seven of 10-12.5s, every one between two ayat.
  const ismail = [2.2, 2.6, 3.7, 4.1, 4.7, 5.6, 5.7, 6.0, 6.3, 6.6, 6.9, 7.0, 7.3, 7.7, 8.1, 8.2, 8.5, 8.8, 9.0, 9.6, 10.2, 10.4, 10.6, 10.8, 10.9, 11.4, 12.5];
  const bar = quietBreakBar(ismail);
  check("a mujawwad reciter's own pauses set the bar above them", bar > 12.5, `bar ${bar.toFixed(1)}s`);
  const gap: BreakCandidate = { startSeconds: 100, endSeconds: 112.9, where: "between" };
  const theirs = confirmBreaks(gap, [w(95, 99.8), w(112.95, 114)], [w(95, 99.9), w(113, 120)], [], bar);
  check("…so a 12.5s silence between his ayat plays", theirs.length === 0, spans(theirs));
  // 16s: past the owner's 15s line for any silence (MIN_QUIET_SECONDS), and
  // still short of the 24s his own pacing asks for.
  const sixteen: BreakCandidate = { startSeconds: 100, endSeconds: 116.4, where: "between" };
  check("…and a 16s one too", confirmBreaks(sixteen, [w(95, 99.8)], [w(95, 99.9)], [], bar).length === 0);
  check(
    "…while the same 16s in a murattal recording is skipped",
    confirmBreaks(sixteen, [w(95, 99.8)], [w(95, 99.9)], [], quietBreakBar([2.1, 2.4, 3.0, 3.3, 3.6])).length === 1,
  );
  check(
    "a silence under 15s is never skipped, even where the reciter barely pauses",
    confirmBreaks(gap, [w(95, 99.8)], [w(95, 99.9)], [], quietBreakBar([2.1, 2.4, 3.0, 3.3, 3.6])).length === 0,
  );
  const long = confirmBreaks({ ...gap, endSeconds: 140 }, [], [], [], bar);
  check("…and a silence well past his own is still a break", long.length === 1, spans(long));
  check("a recording with no pauses keeps the fifteen-second floor", same(quietBreakBar([]), MIN_QUIET_SECONDS) && same(quietBreakBar([2.0, 2.5, 3.0]), MIN_QUIET_SECONDS));

  const fatihah = [{ startSeconds: 104, endSeconds: 150 }];
  // A takbir after the Fatihah, then 21s of quiet: under this bar, but a rakah's.
  const rakahs = confirmBreaks({ startSeconds: 100, endSeconds: 175, where: "between" }, [w(152, 153)], [w(104, 150.5), w(152, 153)], fatihah, 60);
  check(
    "quiet beside an Al-Fatihah is the rakah's, whatever the bar",
    rakahs.length === 2 && rakahs[0].holds === "fatihah" && rakahs[1].holds === "quiet",
    spans(rakahs),
  );
  check(
    "the end of a recording is not held to the bar",
    confirmBreaks({ startSeconds: 300, endSeconds: 318, where: "ending" }, [], [], [], 60).length === 1,
  );
  check(
    "…but is held to 15s: 12s of silence at the end plays",
    confirmBreaks({ startSeconds: 300, endSeconds: 312, where: "ending" }, [], [], [], 60).length === 0,
  );
}

// ---- the jump ---------------------------------------------------------------
const confirmed = [{ startSeconds: 100, endSeconds: 159.6, holds: "fatihah" as const }];
check("inside a confirmed break: to its end", gapSkipTarget(rakah, confirmed, 110) === 159.6);
check("inside an ayah plays on", gapSkipTarget(rakah, confirmed, 95) === null);
check("nearly at the end of it, no jump", gapSkipTarget(rakah, confirmed, 158.5) === null);
check("a gap nobody confirmed is played", gapSkipTarget(rakah, [], 110) === null);
check("an ayah is never jumped from, whatever the list says", gapSkipTarget(rakah, [{ startSeconds: 85, endSeconds: 159.6 }], 95) === null);

// ---- a break measured before a start was moved -----------------------------
{
  const moved = clearOfAyat(confirmed, [a(10, 90, 100), a(11, 150, 170)]);
  check("a start moved into a stored break takes that part off it", moved.length === 1 && same(moved[0].endSeconds, 150 - LAND_BEFORE_SECONDS), spans(moved));
  check("…and if what is left is a pause, it is not a break", clearOfAyat(confirmed, [a(11, 105, 170)]).length === 0);
  check("untouched where nothing overlaps", same(clearOfAyat(confirmed, rakah)[0].endSeconds, 159.6));
}

// ---- real recordings --------------------------------------------------------
type Heard = {
  name: string;
  /** What a transcript of the stretch, read by a person, showed it to hold. */
  heard: string;
  surahNumber: number;
  candidate: BreakCandidate;
  clipStartSeconds: number;
  words: [string, number, number][];
  /** Where the clip is as loud as the reciter, in the recording's seconds. */
  sound: [number, number][];
  /** The breaks that are really there: none, for anything that is recitation. */
  want: [number, number][];
};
const fixture = JSON.parse(
  readFileSync(path.join(process.cwd(), "scripts", "fixtures", "breaks-heard.json"), "utf8"),
) as Heard[];
console.log(`\n${fixture.length} stretches of real recordings, by their measured words:`);
for (const f of fixture) {
  const words: CtcWord[] = f.words.map(([text, start, end]) => ({ text, start, end }));
  const sound = f.sound.map(([startSeconds, endSeconds]) => ({ startSeconds, endSeconds }));
  const got = breaksIn(f.candidate, words, sound, f.clipStartSeconds, f.surahNumber);
  const ok =
    got.length === f.want.length &&
    got.every((g, i) => Math.abs(g.startSeconds - f.want[i][0]) < 0.6 && Math.abs(g.endSeconds - f.want[i][1]) < 0.6);
  check(
    `${f.name}: ${f.heard} → ${f.want.length ? `break ${f.want.map(([s, e]) => `${s.toFixed(1)}–${e.toFixed(1)}`).join(", ")}` : "played"}`,
    ok,
    `got ${spans(got)}`,
  );
}

if (failures) {
  console.error(`\n${failures} gap-skip check(s) failed`);
  process.exit(1);
}
console.log("\nall gap-skip checks passed");
