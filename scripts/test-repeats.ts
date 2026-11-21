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
// A real transcript, Ahmad Al-Ajmy's Maryam 69-86 read straight through
// (whisper's lines, marks stripped). At 865s it heard the end of ayah 73 as
// "للذين امنوا يعملون" — three words that read better as ayah 96 than as 73 —
// and the cursor followed them 23 ayat ahead, so 74-86 were never matched and
// the recitation surfacing at 79 read as the reciter going back. See
// FAR_AHEAD_WORDS. Fails with that check removed.
const MARYAM_AJMY: [number, number, string][] = [
  [820.9, 826.8, "شيعة أيهم أشد على الرحمن"],
  [826.8, 832.9, "عتيا ثم لنحن أعلم بالذين"],
  [832.9, 840, "هم أولى بها صليا وإن يصير"],
  [840, 845.0, "إن منكم إلا واردها كان على"],
  [845.0, 849.8, "ربك حتما مقضيا ثم ننجي"],
  [849.8, 854.9, "الذين اتقوا ونذر الظالمين"],
  [854.9, 859.8, "فيها جثيا وإذا تتلى عليهم"],
  [859.8, 865.2, "آياتنا بينات قال الذين كفروا"],
  [865.2, 870, "للذين آمنوا يعملون"],
  [870, 875.7, "يوم يؤي الفريقين خير مقاما"],
  [875.7, 880.6, "وأحسن نديا وكم أهلكنا"],
  [880.6, 886.2, "قبلهم من قرن هم أحسن أثاثا"],
  [886.2, 891.4, "ورئيا قل من كان في الضلالة"],
  [891.4, 896.9, "فليمدد له الرحمن مدا حتى"],
  [896.9, 900, "إذا رأوا مليما"],
  [900, 904.3, "لا يوعدون إن العذاب وإن"],
  [904.3, 908.8, "الساعة فسيعلمون من هو شر"],
  [908.8, 912.9, "مكانا وأضعف جندا ويزيد"],
  [912.9, 918.5, "الله الذين اهتدوا هدى والباقيات"],
  [918.5, 923.4, "الصالحات خير عند ربك ثوابا"],
  [923.4, 927.6, "وخير مردا أفرأيت الذي"],
  [927.6, 930, "كريم"],
  [930, 934.6, "ونفر بآياتنا وقال لأوتين"],
  [934.6, 939.0, "مالا وولدا أطلع الغيب أم"],
  [939.0, 943.6, "اتخذ عند الرحمن عهدا كلا"],
  [943.6, 948.1, "سنكتب ما يقول ونمد له من"],
  [948.1, 952.4, "العذاب مدا ونرثه ما يقول"],
  [952.4, 956.7, "ويأتينا فردا واتخذوا من"],
  [956.7, 960, "دون الله ال"],
  [960, 964.4, "إله آلهة ليكونوا لهم عزا"],
  [964.4, 970.0, "كلا سيكفرون بعبادتهم ويكونون"],
  [970.0, 975.2, "عليهم ضدا ألم تر أنا أرسلنا"],
  [975.2, 980.4, "الشياطين على الكافرين تؤزهم"],
  [980.4, 984.8, "أزا فلا تعجل عليهم إنما"],
  [984.8, 990, "نعد لهم عدا يوم نح"],
  [990, 995.1, "وحر المتقين إلى الرحمن وفدا"],
  [995.1, 999.5, "ونسوق المجرمين إلى جهنم"],
  [999.5, 1004.2, "وردا لا يملكون الشفاعة إلا"],
  [1004.2, 1008.6, "من اتخذ عند الرحمن عهدا"],
];
{
  const segments = MARYAM_AJMY.map(([startSeconds, endSeconds, text]) => ({ startSeconds, endSeconds, text }));
  const timings = alignAyat(segments, 19, { startAyah: 69 })?.timings ?? [];
  const extra = timings.length - new Set(timings.map((t) => t.ayah)).size;
  const unmatched = timings.filter((t) => t.ayah >= 74 && t.ayah <= 86 && t.confidence < 1).map((t) => t.ayah);
  if (extra > 0 || unmatched.length > 0) {
    failed++;
    console.log(`FAIL  Maryam, Al-Ajmy (real transcript): ${extra} repeats invented, ayat ${unmatched.join(",") || "none"} not matched`);
  }
}

console.log(failed ? `\n${failed} failed` : `\nall good${missed ? ` (${missed} real repeats under damage not fully found — not failed, see header)` : ""}`);
process.exit(failed ? 1 : 0);
