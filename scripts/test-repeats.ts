/**
 * Does alignAyat find the repeats a reciter made, and only those?
 *
 * Built from the corpus, no audio: each case is a recited order ("1-10, then
 * 6-10 again, then 11-30"), cut into transcript-sized lines, and then damaged
 * the way whisper damages a transcript — lines dropped, words dropped and
 * mangled — at four levels. What is counted is the timeline's repeated
 * entries, against how many the order really holds.
 *
 * Two kinds of failure, held to different bars:
 *
 *  - A repeat invented in a recitation read straight through. Never allowed,
 *    at any damage. This is the Nov 2026 bug: Ash-Shu'ara's exact text came
 *    back with 126 repeats, because a refrain matched its copy *behind* the
 *    cursor first, and six reciters' Ash-Shu'ara followed it — 15 of Saud
 *    Al-Shuraim's 226 taps landed on the ayah tapped. With bestPosition's
 *    sort reverted this test fails on Ash-Shu'ara, Ar-Rahman and Al-Baqarah.
 *  - A real repeat. Must be exact on undamaged text; under damage, missing
 *    one is reported and not failed, since the matcher before passes missed
 *    the same ones (Al-Alaq 1-5 twice, from the first level up) and a looser
 *    rule is how repeats get invented.
 *
 *   pnpm test:repeats
 */
import { alignAyat } from "@/lib/ayah-align";
import { loadBySurah } from "@/lib/quran-corpus";

type Order = [number, number][];
const STRAIGHT: [number, Order][] = [
  [26, [[1, 227]]], // eight stories closed by the same two ayat
  [55, [[1, 78]]], // "فبأي آلاء ربكما تكذبان", 31 times
  [77, [[1, 50]]], // "ويل يومئذ للمكذبين", 10 times
  [54, [[1, 55]]],
  [37, [[1, 182]]],
  [5, [[1, 120]]],
  [2, [[1, 141]]],
];
const REPEATS: [number, Order][] = [
  [67, [[1, 10], [6, 10], [11, 30]]], // the bench's repeat scenario
  [96, [[1, 5], [1, 5], [6, 19]]], // Youssef Gebril's Al-Alaq
  [26, [[95, 112], [103, 112], [113, 140]]], // a repeat that opens on the refrain
  [26, [[1, 30], [25, 30], [31, 60]]],
  [55, [[1, 20], [14, 20], [21, 40]]],
  [55, [[10, 30], [13, 16], [17, 40]]],
  [70, [[1, 20], [15, 20], [21, 44]]],
];

let seed = 1;
const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;

function transcript(surah: number, order: Order, damage: number) {
  seed = 7 + surah;
  const ayat = new Map((loadBySurah().get(surah) ?? []).map((a) => [a.ayah, a.words]));
  const segments: { startSeconds: number; endSeconds: number; text: string }[] = [];
  let t = 0;
  for (const [from, to] of order) {
    const words: string[] = [];
    for (let a = from; a <= to; a++) words.push(...(ayat.get(a) ?? []));
    for (let i = 0; i < words.length; i += 6) {
      let line = words.slice(i, i + 6);
      const seconds = line.length * 0.6;
      if (damage && rnd() < 0.08 * damage) { t += seconds + 0.2; continue; }
      if (damage) {
        line = line.filter(() => rnd() > 0.1 * damage).map((w) => (rnd() < 0.1 * damage ? w.slice(0, -1) : w));
      }
      if (line.length) segments.push({ startSeconds: t, endSeconds: t + seconds, text: line.join(" ") });
      t += seconds + 0.2;
    }
    t += 2;
  }
  return segments;
}

function heldTwice(order: Order): number {
  const count = new Map<number, number>();
  for (const [from, to] of order) for (let a = from; a <= to; a++) count.set(a, (count.get(a) ?? 0) + 1);
  return [...count.values()].reduce((n, c) => n + c - 1, 0);
}

let failed = 0;
let missed = 0;
for (const damage of [0, 1, 2, 3]) {
  for (const [kind, cases] of [["straight", STRAIGHT], ["repeat", REPEATS]] as const) {
    for (const [surah, order] of cases) {
      const aligned = alignAyat(transcript(surah, order, damage), surah, { startAyah: order[0][0] });
      const timings = aligned?.timings ?? [];
      const extra = timings.length - new Set(timings.map((t) => t.ayah)).size;
      const want = heldTwice(order);
      const label = `damage ${damage}  ${surah} ${order.map(([f, e]) => `${f}-${e}`).join(", ")}`;
      if (kind === "straight" && extra > 0) {
        failed++;
        console.log(`FAIL  ${label}: ${extra} repeats invented`);
      } else if (kind === "repeat" && damage === 0 && extra !== want) {
        failed++;
        console.log(`FAIL  ${label}: ${extra} repeated entries, ${want} recited`);
      } else if (kind === "repeat" && extra > want + 2) {
        failed++;
        console.log(`FAIL  ${label}: ${extra} repeated entries, only ${want} recited`);
      } else if (extra !== want) {
        missed++;
        console.log(`note  ${label}: ${extra} repeated entries, ${want} recited`);
      }
    }
  }
}
console.log(failed ? `\n${failed} failed` : `\nall good${missed ? ` (${missed} real repeats under damage not fully found — not failed, see header)` : ""}`);
process.exit(failed ? 1 : 0);
