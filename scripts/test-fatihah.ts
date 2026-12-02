/**
 * Covers `findFatihahRecitations` without audio, on transcripts built from the
 * corpus: which stretches of a recording are Al-Fatihah, and — as important —
 * which are not.
 *
 * The finder decides what the cleanup sheet offers to delete with its box
 * already ticked, so both directions are a real failure. A Fatihah missed is
 * one left in the track; a surah's own words taken for Al-Fatihah is
 * recitation cut out. The negatives here are the phrases the two share.
 *
 * What it cannot cover is whisper: a transcript with a Fatihah's opening lost
 * at a window seam, or its times running early. For that, run the finder over
 * a real Taraweeh recording — measured on the six-rakah Al-Baqarah it finds 6
 * of 6, and 1 of 1 in an Ash-Shu'ara that has one between ayat 48 and 49.
 */
import type { TranscriptSegment } from "@/lib/detect-audio";
import { FATIHAH_ALONE_WORDS_AROUND, findFatihahRecitations, rakahFatihahs, snapToFatihahs } from "@/lib/detect-boundaries";
import { wordsToLines } from "@/lib/measured-words";
import { loadBySurah } from "@/lib/quran-corpus";
import yusufNight from "./fixtures/fatihah-yusuf-42-43-words.json";
import yusufFused from "./fixtures/fatihah-yusuf-21-22-fused.json";
import kahfFused from "./fixtures/fatihah-kahf-98-fused.json";
import nahlStray from "./fixtures/fatihah-nahl-stray-basmala.json";
import yunusStray from "./fixtures/fatihah-yunus-stray-alayhim.json";
import hajjOpening from "./fixtures/fatihah-hajj-55-unmeasured-opening.json";
import zumarOpening from "./fixtures/fatihah-zumar-6-unmeasured-opening.json";
import baqarahOpening from "./fixtures/fatihah-opening-baqarah-153.json";
import anbiyaOpening from "./fixtures/fatihah-opening-anbiya-42-fused.json";
import imran122Opening from "./fixtures/fatihah-opening-imran-122.json";
import imran156Opening from "./fixtures/fatihah-opening-imran-156.json";
import fusedDallin from "./fixtures/fatihah-fused-dallin-baqarah-197-203.json";
import fusedAlimHamdu from "./fixtures/fatihah-fused-alim-hamdu-baqarah-137.json";
import fusedBasmala from "./fixtures/fatihah-fused-basmala-baqarah-61.json";
import takbirHamdu1638 from "./fixtures/fatihah-takbir-hamdu-1638.json";
import takbirHamdu2280 from "./fixtures/fatihah-takbir-hamdu-2280.json";
import israVric2024 from "./fixtures/fatihah-basmala-isra-vric2024.json";
import garbledOpening from "./fixtures/fatihah-garbled-opening-n14.json";
import mulkBasmala from "./fixtures/fatihah-basmala-mulk-1.json";
import mujadilaBasmala from "./fixtures/fatihah-basmala-mujadila-1.json";
import israBasmala from "./fixtures/fatihah-basmala-isra-1.json";
import zukhrufOpening from "./fixtures/fatihah-zukhruf-1-unmeasured-ha-mim.json";
import muzzammilSabila from "./fixtures/fatihah-muzzammil-19-sabila-takbir-basmala.json";

const bySurah = loadBySurah();
const text = (surah: number, from: number, to: number) =>
  bySurah
    .get(surah)!
    .filter((a) => a.ayah >= from && a.ayah <= to)
    .map((a) => a.words.join(" "));

/** Ayat laid end to end as thirty-second lines, ten words to five seconds. */
function transcript(...parts: string[][]): { segments: TranscriptSegment[]; starts: number[] } {
  const words: { word: string; t: number }[] = [];
  const starts: number[] = [];
  let t = 0;
  for (const part of parts) {
    starts.push(t);
    for (const ayah of part) for (const word of ayah.split(" ")) {
      words.push({ word, t });
      t += 0.5;
    }
    t += 3; // the pause between one recitation and the next
  }
  const segments: TranscriptSegment[] = [];
  for (const w of words) {
    const last = segments[segments.length - 1];
    if (last && w.t < last.startSeconds + 30) {
      last.text += ` ${w.word}`;
      last.endSeconds = w.t + 0.5;
    } else {
      segments.push({ startSeconds: w.t, endSeconds: w.t + 0.5, text: w.word });
    }
  }
  return { segments, starts };
}

let failures = 0;
function check(name: string, ok: boolean, detail = "") {
  if (!ok) failures++;
  console.log(`${ok ? "ok  " : "FAIL"}  ${name}${ok || !detail ? "" : `\n        ${detail}`}`);
}
const show = (r: { startSeconds: number; endSeconds: number }[]) =>
  r.map((x) => `${x.startSeconds.toFixed(1)}-${x.endSeconds.toFixed(1)}`).join(" ") || "none";

const FATIHAH = text(1, 1, 7);

// A Taraweeh recording, three rakahs: every Fatihah, each where it is.
{
  const { segments, starts } = transcript(FATIHAH, text(2, 1, 10), FATIHAH, text(2, 11, 20), FATIHAH, text(2, 21, 29));
  const found = findFatihahRecitations(segments);
  check("finds every Fatihah of three rakahs", found.length === 3, show(found));
  check(
    "each within five seconds of where it was put",
    found.length === 3 && [0, 2, 4].every((p, i) => Math.abs(found[i].startSeconds - starts[p]) <= 5),
    `${show(found)} against ${[0, 2, 4].map((p) => starts[p].toFixed(1)).join(" ")}`,
  );
  check(
    "none reaches into the surah after it",
    found.length === 3 && [1, 3, 5].every((p, i) => found[i].endSeconds <= starts[p] + 5),
    `${show(found)} against ${[1, 3, 5].map((p) => starts[p].toFixed(1)).join(" ")}`,
  );
}

// Recited without its Basmala, as most imams do aloud.
{
  const { segments } = transcript(text(1, 2, 7), text(36, 1, 12));
  check("finds one recited from al-hamdu", findFatihahRecitations(segments).length === 1);
}

// Al-Fatihah on its own is a recitation of Al-Fatihah.
{
  const { segments } = transcript(FATIHAH);
  check("finds it when it is the whole recording", findFatihahRecitations(segments).length === 1);
}

// The phrases other surahs share with it. Each of these scored 1.000 as a
// *line* of Al-Fatihah under the finder this replaced; none is a recitation.
for (const [surah, from, to, why] of [
  [2, 160, 166, "Al-Baqarah 163 ends ar-rahman ar-raheem"],
  [37, 171, 182, "As-Saffat closes on al-hamdu lillahi rabbi l-alameen"],
  [39, 70, 75, "Az-Zumar closes on the same"],
  [6, 40, 48, "Al-An'am 45 has it mid-passage"],
  [10, 7, 12, "Yunus 10 has it as the people of Paradise's call"],
  [59, 18, 24, "Al-Hashr 22 has ar-rahman ar-raheem"],
  [27, 26, 33, "An-Naml 30 quotes the Basmala itself"],
  [26, 1, 60, "a long surah with none in it"],
] as const) {
  const { segments } = transcript(text(surah, from, to));
  const found = findFatihahRecitations(segments);
  check(`none in ${surah}:${from}-${to} (${why})`, found.length === 0, show(found));
}

// A transcript's damage — one word in six gone — must not hide one.
{
  let n = 0;
  const thin = (ayat: string[]) => ayat.map((a) => a.split(" ").filter(() => ++n % 6 !== 0).join(" "));
  const { segments } = transcript(thin(FATIHAH), thin(text(18, 1, 10)), thin(FATIHAH), thin(text(18, 11, 20)));
  check("finds both through a damaged transcript", findFatihahRecitations(segments).length === 2, show(findFatihahRecitations(segments)));
}

check("an empty transcript has none", findFatihahRecitations([]).length === 0);

// ---- a word fused across the edge (measured words) ----------------------------
// The CTC model can write the end of a Fatihah, the aameen and the surah's
// opening as one long token. Both shapes are from real YouTube Taraweeh
// uploads, Nov 22 2026; the cut may pass such a token only where nothing of
// the surah can be in it.
{
  type W = { text: string; start: number; end: number };
  const run = (...parts: (string[] | W)[]) => {
    const out: W[] = [];
    let t = 0;
    for (const part of parts) {
      if (!Array.isArray(part)) {
        // Close behind the last word and a real pause after, as measured on
        // both recordings: 0.5s before the token, 1.1-2.6s after it.
        const from = (out[out.length - 1]?.end ?? 0) + 0.5;
        out.push({ text: part.text, start: from, end: from + (part.end - part.start) });
        t = out[out.length - 1].end + 2.6;
        continue;
      }
      for (const ayah of part) for (const word of ayah.split(" ")) {
        out.push({ text: word, start: t, end: t + 0.6 });
        t += 0.8;
      }
      t += 2.5;
    }
    return wordsToLines(out);
  };
  const fatihah = text(1, 2, 7);
  // Fatihah, then "aameen + Ta-Ha" as one 10.6s token, then Ta-Ha 2 from its
  // second word: the token holds Ta-Ha 1 and the "ma" of ayah 2.
  const tahaLines = run(fatihah, { text: "آمطها", start: 0, end: 10.6 }, [text(20, 2, 2)[0].split(" ").slice(1).join(" "), ...text(20, 3, 6)]);
  const tahaToken = tahaLines.flatMap((l) => l.words ?? []).find((w) => w.text === "آمطها")!;
  const taha = findFatihahRecitations(tahaLines);
  check("a fused 'aameen Ta-Ha' is not cut with the Fatihah", taha.length === 1 && taha[0].endSeconds <= tahaToken.startSeconds,
    `${show(taha)}, token from ${tahaToken.startSeconds.toFixed(1)}s`);
  // Ash-Shu'ara 30-48, Fatihah, a 9.2s drawn-out "ad-dallin" with its aameen,
  // then ayah 49 from its first word: nothing of the surah is missing.
  const ashLines = run(text(26, 30, 48), fatihah, { text: "الطالّيلين", start: 0, end: 9.2 }, text(26, 49, 60));
  const ashToken = ashLines.flatMap((l) => l.words ?? []).find((w) => w.text === "الطالّيلين")!;
  const ash = findFatihahRecitations(ashLines);
  check("a long aameen with the surah resuming at an ayah's first word is cut with the Fatihah",
    ash.length === 1 && ash[0].endSeconds >= (ashToken.endSeconds ?? 0), `${show(ash)}, token to ${ashToken.endSeconds?.toFixed(1)}s`);

  // Two of Abdullah Abualnaja's Taraweeh uploads, measured Nov 23 2026: both
  // cuts stopped short and left "…ad-dallin, aameen" in front of the surah.
  // Exact gaps and lengths as the CTC model wrote them.
  const timed = (...parts: (string[] | { text: string; gapBefore: number; seconds: number; gapAfter?: number })[]) => {
    const out: W[] = [];
    let t = 0;
    for (const part of parts) {
      if (!Array.isArray(part)) {
        const from = (out[out.length - 1]?.end ?? 0) + part.gapBefore;
        out.push({ text: part.text, start: from, end: from + part.seconds });
        // The next word adds its own 0.15s.
        t = out[out.length - 1].end + (part.gapAfter ?? 0.15) - 0.15;
        continue;
      }
      for (const ayah of part) for (const word of ayah.split(" ")) {
        t += 0.15;
        out.push({ text: word, start: t, end: t + 0.6 });
        t += 0.6;
      }
    }
    return wordsToLines(out);
  };
  // Al-A'la: the recording opens on the Fatihah, then a 9.1s "ad-dallin +
  // aameen", 3.4s of quiet, and the surah from the first word of ayah 1.
  // Nothing of the surah is before ayah 1, so nothing can be in the token.
  const alaLines = timed(fatihah, { text: "وذقوا", gapBefore: 0.14, seconds: 1.27 }, { text: "ال", gapBefore: 0.04, seconds: 9.06, gapAfter: 3.38 },
    text(87, 1, 8));
  const alaToken = alaLines.flatMap((l) => l.words ?? []).find((w) => w.text === "ال")!;
  const ala = findFatihahRecitations(alaLines);
  check("an opening Fatihah's long aameen goes when the surah begins at ayah 1",
    ala.length === 1 && ala[0].endSeconds >= (alaToken.endSeconds ?? 0), `${show(ala)}, token to ${alaToken.endSeconds?.toFixed(1)}s`);
  // As-Saffat 20-23, Fatihah, "ad-dal" then a 6.9s "-leen aameen": the pause
  // before the token (1.26s) is wider than the one after it (0.91s), so the
  // widest pause put the cut in front of the aameen. Ayah 24 resumes from its
  // first word and 23 was heard before: everything between is the Fatihah's.
  const saffatLines = timed(text(37, 20, 23), fatihah, { text: "الضا", gapBefore: 0.1, seconds: 0.74 },
    { text: "الينليم", gapBefore: 1.26, seconds: 6.9, gapAfter: 0.91 }, text(37, 24, 30));
  const saffatToken = saffatLines.flatMap((l) => l.words ?? []).find((w) => w.text === "الينليم")!;
  const saffat = findFatihahRecitations(saffatLines);
  check("a fused aameen goes when the surah resumes at the next ayah, whichever pause is wider",
    saffat.length === 1 && saffat[0].endSeconds >= (saffatToken.endSeconds ?? 0), `${show(saffat)}, token to ${saffatToken.endSeconds?.toFixed(1)}s`);
  // Yusuf 7-22, Nov 23 2026: the CTC model wrote the Fatihah's last ayah as
  // "صراط الذين انعمت عليهم ويل البرضو عليه" and a 13.7s "ولا الضالين
  // آمين", and the matcher placed none of it, so the run ended at ayah 6
  // and the cut left all of ayah 7 in. Ayah 18 was heard before it; 19 after.
  const yusufLines = timed(text(12, 15, 18), text(1, 2, 6), ["صراط الذين انعمت عليهم ويل البرضو عليه"],
    { text: "ولاطاليلوجات", gapBefore: 0.32, seconds: 13.71, gapAfter: 1.2 }, text(12, 19, 24));
  const yusufToken = yusufLines.flatMap((l) => l.words ?? []).find((w) => w.text === "ولاطاليلوجات")!;
  const yusuf = findFatihahRecitations(yusufLines);
  check("ayah 7 heard too garbled to place is still the Fatihah's",
    yusuf.length === 1 && yusuf[0].endSeconds >= (yusufToken.endSeconds ?? 0), `${show(yusuf)}, token to ${yusufToken.endSeconds?.toFixed(1)}s`);
  // …but a surah resuming on "الذين" after a Fatihah that really ended is
  // not taken as ayah 7: Al-Baqarah 3 opens on it.
  const baqLines = timed(text(1, 1, 7), { text: "امين", gapBefore: 0.3, seconds: 1.5, gapAfter: 2.5 }, text(2, 3, 8));
  const baqWords = baqLines.flatMap((l) => l.words ?? []);
  const baq3 = baqWords[baqWords.findIndex((w) => w.text === "امين") + 1];
  const baq = findFatihahRecitations(baqLines);
  check("…and a surah opening on 'alladhina' after the Fatihah keeps it",
    baq.length === 1 && baq[0].endSeconds <= baq3.startSeconds, `${show(baq)}, Al-Baqarah 3 at ${baq3.startSeconds.toFixed(1)}s`);
  // The same night's Yusuf 22-57, real measured words between ayat 42 and 43
  // (scripts/fixtures/fatihah-yusuf-42-43-words.json). Ayah 7's "الذين" was
  // placed as Yusuf 42, which stopped the run there and ended the cut in the
  // middle of the Fatihah, at 700.8s. "وقال" (Yusuf 43) is at 722.14.
  const night = findFatihahRecitations(wordsToLines(yusufNight));
  check("a stray placement inside ayah 7 doesn't end the Fatihah there",
    night.length === 1 && night[0].endSeconds > 718.6 && night[0].endSeconds <= 722.14, show(night));
  const ayah24 = saffatLines.flatMap((l) => l.words ?? []).find((w) => w.text === text(37, 24, 24)[0].split(" ")[0])!;
  check("…and stops before the surah", saffat.length === 1 && saffat[0].endSeconds <= ayah24.startSeconds,
    `${show(saffat)}, ayah 24 at ${ayah24.startSeconds.toFixed(1)}s`);
}

// ---- the surah's last word fused into the Basmala (measured words + sound) ----
// Real CTC words and loudness from Taraweeh uploads, Nov 28 2026. Where
// the words leave the surah's ayah unfinished and the next token opens with
// its next word, the cut starts at the reciter's first real pause after it.
{
  type Fixture = { words: { text: string; start: number; end: number }[]; env: { fromSeconds: number; rate: number; db: number[] } };
  const load = (f: Fixture) => {
    const lines = wordsToLines(f.words);
    const env = new Float64Array(Math.ceil((f.words[f.words.length - 1].end + 60) * f.env.rate)).fill(-100);
    env.set(f.env.db, f.env.fromSeconds * f.env.rate);
    return { lines, env };
  };
  const near = (found: { startSeconds: number; endSeconds: number }[], t: number) =>
    found.find((r) => Math.abs(r.startSeconds - t) < 15);

  // Moaz Abied's Yusuf: "المحسني" + "رحمان", one 5.75s token from 632.36s,
  // and the cut began at 632.29. "Al-muhsinin" is voiced to 634.9, the
  // reciter silent 635.0-635.9, the Basmala at 636.
  {
    const { lines, env } = load(yusufFused);
    const fused = findFatihahRecitations(lines, env);
    check("Yusuf 22's last word fused into the Basmala stays: the cut starts in the pause after it",
      fused.length === 1 && fused[0].startSeconds >= 635.0 && fused[0].startSeconds <= 635.9, show(fused));
    const blind = findFatihahRecitations(lines);
    check("…which the words alone can't see (the token is under MAX_EDGE_WORD_SECONDS)",
      blind.length === 1 && blind[0].startSeconds < 633, show(blind));
  }
  // Abdullah Abualnaja's Al-Kahf: "حقا", 18:98's last word, written into the
  // Basmala as "حقرحمان" and placed as Al-Fatihah 1, so the cut began on it, at
  // 276.79. Whisper hears "rabbi haqqa" whole only through 279.3; the qaf's
  // 0.6s closure at 277.44 is inside the word; the pause is 279.2-280.4.
  {
    const { lines, env } = load(kahfFused);
    const cut = near(findFatihahRecitations(lines, env), 278);
    check("Al-Kahf 98's 'haqqa', fused and placed as the Fatihah's, stays: the cut starts after the word, not in its qaf",
      !!cut && cut.startSeconds >= 279.2 && cut.startSeconds <= 280.4, cut ? show([cut]) : "none");
  }
  // Youssef Gebril's An-Nahl: the Basmala's "الله" was placed as An-Nahl 80's
  // first word, run straight into the Fatihah's "الرحمن" (0.1s), so the cut
  // began after "bismillah". It is the Fatihah's word due there and is given
  // back (`adoptStrays`); the pause rule must not fire on it either. "بسم" is
  // at 1287.18; the takbir before it ends 1284.84.
  {
    const { lines, env } = load(nahlStray);
    const cut = near(findFatihahRecitations(lines, env), 1288);
    check("a Basmala word placed in the surah is the Fatihah's: An-Nahl's cut takes 'bismillah'",
      !!cut && cut.startSeconds > 1284.84 && cut.startSeconds < 1287.18, cut ? show([cut]) : "none");
  }
  // His Yunus: ayah 7's second "عليهم" placed as Yunus 10, 0.14s after
  // "المغضوب". The cut ended there and left "'alayhim wa la d-dallin,
  // aameen" in, and kept resumesWhole from seeing 10:8 go on to 10:9, whose
  // "ان" is at 427.47; the aameen ends 426.44.
  {
    const { lines, env } = load(yunusStray);
    const cut = near(findFatihahRecitations(lines, env), 383);
    check("ayah 7's own word placed in the surah is the Fatihah's: Yunus's cut runs to 10:9",
      !!cut && cut.endSeconds >= 426.44 && cut.endSeconds <= 427.47, cut ? show([cut]) : "none");
  }
  // The end side. His Al-Hajj resumes at 55, "wa la yazalu", whose "wa la"
  // nothing measured (the model's one "ولا" being the Fatihah's): voice from
  // 6179.2, "yazalu" written at 6180.0. The widest pause ended the cut at
  // 6179.77, on the "wa". The fused "ad-dallin aameen" ends 6174.0.
  {
    const { lines, env } = load(hajjOpening);
    const cut = findFatihahRecitations(lines, env).find((r) => r.endSeconds > 6170 && r.endSeconds < 6185);
    check("a surah resuming mid ayah keeps its unmeasured opening: Al-Hajj 55's 'wa la' stays",
      !!cut && cut.endSeconds >= 6174.0 && cut.endSeconds <= 6179.2, cut ? show([cut]) : "none");
  }
  // Abualnaja's Az-Zumar resumes at 6 with "khalaqakum" unplaced, voiced from
  // 179.5 after a near-silence from 178.4; the cut ended at 179.83.
  {
    const { lines, env } = load(zumarOpening);
    const cut = near(findFatihahRecitations(lines, env), 120);
    check("…and Az-Zumar 6's 'khalaqakum' stays",
      !!cut && cut.endSeconds >= 178.4 && cut.endSeconds <= 179.5, cut ? show([cut]) : "none");
  }
  // Single rakahs of an excerpt (Abualnaja, Nov 28 2026): the recording opens
  // on the Fatihah, so nothing of the surah is before it, and "ad-dallin"
  // drawn out past MAX_EDGE_WORD_SECONDS stopped the cut in front of it.
  // Al-Baqarah 153: "ولالضلي" 35.04-41.17, the aameen in a hall's decay to
  // about 47, near-silence to 49.9, "يا" (one corpus word with "ايها") at
  // 50.23 and voiced from 50.0. The cut ended at 34.92.
  {
    const { lines, env } = load(baqarahOpening);
    const cut = near(findFatihahRecitations(lines, env), 0);
    check("an opening Fatihah's drawn-out 'ad-dallin' goes when an excerpt resumes on 'ya ayyuha'",
      !!cut && cut.endSeconds >= 47 && cut.endSeconds <= 50.0, cut ? show([cut]) : "none");
  }
  // Al-Anbiya 42: "الضا" 43.57-50.11, then the aameen and "qul" as one token,
  // "امنقل" 52.49-59.84, the aameen voiced to about 55, quiet 55.3-59.2, "qul"
  // from 59.25. The cut ended at 43.47.
  {
    const { lines, env } = load(anbiyaOpening);
    const cut = near(findFatihahRecitations(lines, env), 0);
    check("…and an aameen fused onto the excerpt's first word goes, up to the pause before it",
      !!cut && cut.endSeconds >= 55.5 && cut.endSeconds <= 59.25, cut ? show([cut]) : "none");
  }
  // Aal-E-Imran 122: "ad-dallin" and the aameen as one 7.3s token with no
  // article, "ضاليمن" 30.44-37.75; quiet to -54 dB 38.0-39.9; "idh" at 40.17.
  // The cut ended 30.19, before the token.
  {
    const { lines, env } = load(imran122Opening);
    const cut = near(findFatihahRecitations(lines, env), 0);
    check("…and an 'ad-dallin' written without its article (Aal-E-Imran 122)",
      !!cut && cut.endSeconds >= 37.75 && cut.endSeconds <= 40.17, cut ? show([cut]) : "none");
  }
  // Aal-E-Imran 156: "الضي" then "لينمن" (its second half and the aameen),
  // quiet 37.0-38.4, "يا" 38.67 then "ايها", which alone is a letter from
  // the corpus's one word "يايها". The cut ended 33.07, inside the aameen.
  {
    const { lines, env } = load(imran156Opening);
    const cut = near(findFatihahRecitations(lines, env), 0);
    check("…and one in halves, before 'ya ayyuha' heard as two words (Aal-E-Imran 156)",
      !!cut && cut.endSeconds >= 36.82 && cut.endSeconds <= 38.67, cut ? show([cut]) : "none");
  }
  // Mid-recording, after a rakah's Fatihah: "ad-dallin + aameen" and the
  // ayah's first word as one token, then its second word placed (Ahmed Ali's
  // Al-Baqarah night). "الضالينمالحج" 1385.92-1407.22, quiet 1395.1-1406.3,
  // "ashhur" at 1407.34; "الضاليواذكروا" 1655.70-1673.46, quiet to 1672.7,
  // "Allah" at 1673.50. Both cuts stopped at the token's start.
  {
    const { lines, env } = load(fusedDallin);
    const found = findFatihahRecitations(lines, env);
    const a = found.find((r) => r.startSeconds > 1250 && r.startSeconds < 1390);
    const b = found.find((r) => r.startSeconds > 1600 && r.startSeconds < 1660);
    check("a rakah's 'ad-dallin + aameen' fused onto the surah's next word goes, to the quiet inside it (2:197)",
      !!a && a.endSeconds >= 1395.1 && a.endSeconds <= 1406.3, a ? show([a]) : "none");
    check("…and 2:203", !!b && b.endSeconds >= 1664.4 && b.endSeconds <= 1672.7, b ? show([b]) : "none");
  }
  // The start side: 2:137's "al-'alim" and the Fatihah's "al-hamdu" as one
  // 6.65s token, "العميمالحمد" 392.22-398.87 (Abualnaja's Al-Baqarah
  // 126-150). Voice to 395.9, silence to 397.9, "لله" placed at 398.99. The
  // cut began 398.93, after "al-hamdu".
  {
    const { lines, env } = load(fusedAlimHamdu);
    const cut = findFatihahRecitations(lines, env).find((r) => r.startSeconds > 380 && r.startSeconds < 410);
    check("a cut starts before a Fatihah opening fused onto the surah's last word, after that word",
      !!cut && cut.startSeconds >= 395.9 && cut.startSeconds <= 397.9, cut ? show([cut]) : "none");
  }
  // …and where that token is placed as the surah's last word: 2:61's
  // "ya'tadun" written as a 10.4s "يعتلو" (639.37-649.75) holding the
  // Basmala (voiced 644.0-647.5) and "al-hamdu"; "لله" the Fatihah's first
  // placed word. Quiet 642.75-643.9. The cut began 649.81.
  {
    const { lines, env } = load(fusedBasmala);
    const cut = findFatihahRecitations(lines, env).find((r) => r.startSeconds > 630 && r.startSeconds < 660);
    check("…and where the surah's last word placed holds the Basmala too",
      !!cut && cut.startSeconds >= 642.5 && cut.startSeconds <= 644.0, cut ? show([cut]) : "none");
  }
  // The rakah's takbir fused onto the Fatihah's opening, unplaced (Qari Ahmed
  // Ali's VRIC Night Eight): "اكبرهالحمد" 1638.21-1643.76 after "اكبرالله"
  // ending 1638.09; the cut began on "lillahi", 1643.82.
  {
    const { lines, env } = load(takbirHamdu1638);
    const cut = findFatihahRecitations(lines, env).find((r) => r.startSeconds > 1600 && r.startSeconds < 1660);
    check("a takbir fused onto 'al-hamdu' goes with the Fatihah",
      !!cut && cut.startSeconds >= 1638.09 && cut.startSeconds <= 1638.21, cut ? show([cut]) : "none");
  }
  // …and where "lillahi rabb" are unplaced and "al-'alamin" a stray put in
  // Al-A'raf 149: "اكبرالحمد" 2280.90-2287.99 after "Allahu" at 2271.
  {
    const { lines, env } = load(takbirHamdu2280);
    const cut = findFatihahRecitations(lines, env).find((r) => r.startSeconds > 2260 && r.startSeconds < 2300);
    check("…read back over 'lillahi rabbil 'alamin' to the takbir",
      !!cut && cut.startSeconds > 2265 && cut.startSeconds <= 2280.9, cut ? show([cut]) : "none");
  }
  // Youssef Gebril's Al-Muzzammil (TikTok, the owner's report Dec 1 2026):
  // 73:19's last word "sabila", the takbir and the Basmala written as one
  // 17s token, 251.35-268.38, then "الحمض الرب العالمين" unplaced; the cut
  // began at "ar-rahman", 273.64, with all of that left in. "Sabila" is
  // voiced to 254.0, the takbir 254.9-256.7, a splice of digital silence
  // 256.75-257.6, the Basmala from 264; 73:20 resumes whole at 316.01.
  {
    const { lines, env } = load(muzzammilSabila);
    const cut = findFatihahRecitations(lines, env).find((r) => r.startSeconds > 240 && r.startSeconds < 280);
    check("a token finishing the ayah before a Fatihah, the surah resuming at the next ayah: the cut starts in the pause after it",
      !!cut && cut.startSeconds >= 254.0 && cut.startSeconds <= 264.0 && cut.endSeconds <= 316.01, cut ? show([cut]) : "none");
  }
  // Night Fourteen's Al-Isra: "ad-dallin" and the aameen ran together to
  // 47.2, quiet to 52.4, the Basmala 53.0-57.0, "subhana" at 59.28. The
  // Basmala was taken for the aameen (3.2s of voice) and cut: the cut ended
  // 59.03. An aameen doesn't come after 5s of quiet.
  {
    const { lines, env } = load(israVric2024);
    const cut = near(findFatihahRecitations(lines, env), 0);
    check("a Basmala after a long quiet is not the aameen (Al-Isra, Night Fourteen)",
      !!cut && cut.endSeconds >= 47.2 && cut.endSeconds <= 53.0, cut ? show([cut]) : "none");
  }
  // The same night, a whole rakah's Fatihah never found: ayat 6-7 placed (12
  // words) and everything before them garbled and fused ("كررالحمد",
  // "العالمينالرحمايوم", "لدينااك", "واياستعين"), so the run held two ayat.
  // Voice from 2488.95 ("Allahu akbar"), 17:67 "wa idha" at 2544.50.
  {
    const { lines, env } = load(garbledOpening);
    const cut = findFatihahRecitations(lines, env).find((r) => r.startSeconds > 2470 && r.startSeconds < 2530);
    check("a Fatihah whose opening came out garbled is still found, takbir and all",
      !!cut && cut.startSeconds >= 2482 && cut.startSeconds <= 2488.95 && cut.endSeconds <= 2544.5 && cut.endSeconds >= 2536,
      cut ? show([cut]) : "none");
  }
  // The guard it keeps: the same sound and the same Fatihah, but the surah
  // taken up at Ar-Rahman 2 with ayah 1, one word, fused onto the aameen in
  // a token short enough to pass. Nothing says ayah 1 isn't in it, so the
  // cut stays in front of it (MIN_HIDDEN_AYAH_WORDS).
  {
    const f = anbiyaOpening as typeof anbiyaOpening;
    const k = f.words.findIndex((w) => w.text === "آمِنَقُلْ");
    const rahman = text(55, 2, 4).join(" ").split(" ");
    const words = [...f.words.slice(0, k), { ...f.words[k], text: "آمِينَالرَّحْمَٰن", end: f.words[k].start + 5 },
      ...f.words.slice(k + 1, k + 1 + rahman.length).map((w, i) => ({ ...w, text: rahman[i] }))];
    const { lines, env } = load({ ...f, words });
    const cut = near(findFatihahRecitations(lines, env), 0);
    check("…but not where the ayah before is short enough to be in the token (Ar-Rahman 1)",
      !!cut && cut.endSeconds <= 52.49, cut ? show([cut]) : "none");
  }
  // Nor where it could be inside the drawn-out "ad-dallin" itself: the same
  // sound, Ar-Rahman 2 from its first word where "qul" was.
  {
    const f = anbiyaOpening as typeof anbiyaOpening;
    const k = f.words.findIndex((w) => w.text === "آمِنَقُلْ");
    const rahman = text(55, 2, 8).join(" ").split(" ");
    const words = [...f.words.slice(0, k), ...f.words.slice(k + 1, k + 1 + rahman.length).map((w, i) => ({ ...w, text: rahman[i] }))];
    const { lines, env } = load({ ...f, words });
    const cut = near(findFatihahRecitations(lines, env), 0);
    check("…nor where it could be inside the drawn-out 'ad-dallin'",
      !!cut && cut.endSeconds <= 50.11, cut ? show([cut]) : "none");
  }
  // The surah resumes whole at ayah 1, and the reciter's Basmala in front of
  // it is the surah's (Qari Ahmed Ali's Taraweeh, Nov 28 2026). Al-Mulk: "bism"
  // inside a 22.7s "ad-dallin" token, "ar-rahman ar-rahim" measured but
  // unplaced, voiced 59.0-64.0 after quiet from 54; Tabarak at 64.62. The cut
  // ended at 64.37.
  {
    const { lines, env } = load(mulkBasmala);
    const cut = near(findFatihahRecitations(lines, env), 0);
    check("a Basmala said before ayah 1 stays with the surah (Al-Mulk)",
      !!cut && cut.endSeconds >= 55 && cut.endSeconds <= 59.0, cut ? show([cut]) : "none");
  }
  // Al-Mujadila: nothing of the Basmala measured, voiced 53.0-57.9 after quiet
  // from 46.4; "qad" at 58.20. The cut ended at 57.95.
  {
    const { lines, env } = load(mujadilaBasmala);
    const cut = near(findFatihahRecitations(lines, env), 0);
    check("…measured or not (Al-Mujadila)",
      !!cut && cut.endSeconds >= 47 && cut.endSeconds <= 53.0, cut ? show([cut]) : "none");
  }
  // Al-Isra: "ad-dallin" and the aameen as one 20.9s token placed as
  // Al-Fatihah 7, 34.38-55.28, its end inside the Basmala (voiced 52.5-56.4,
  // nothing measured); quiet 44-52.4; "subhana" at 58.64. The cut ended 58.39.
  {
    const { lines, env } = load(israBasmala);
    const cut = near(findFatihahRecitations(lines, env), 0);
    check("…nor inside a placed token whose end runs into it (Al-Isra)",
      !!cut && cut.endSeconds >= 44 && cut.endSeconds <= 52.5, cut ? show([cut]) : "none");
  }
  // Qari Ahmed Ali, Ash-Shura 53 → Fatihah → Az-Zukhruf: the new surah's
  // Basmala and "Ha Mim" (43:1) are voiced 303.2-310.5 with nothing
  // measured, after silence from 302.8; the first word placed is 43:2's
  // "wal-kitab" at 311.0. Not "resuming whole" (another surah, ayah 2) and
  // not mid ayah, so neither rule looked: the cut ended at 310.76 and took
  // the surah's first ayah.
  {
    const { lines, env } = load(zukhrufOpening);
    const cut = near(findFatihahRecitations(lines, env), 266);
    check("a new surah opening unmeasured keeps it: Az-Zukhruf's Basmala and 'Ha Mim' stay",
      !!cut && cut.endSeconds >= 298.5 && cut.endSeconds <= 303.2, cut ? show([cut]) : "none");
  }
}

// ---- a talk-trim edge inside a Fatihah (snapToFatihahs) ----------------------
// The talk trim cuts on whisper's 30s windows. On an Abualnaja reel of Al-Fatihah
// then An-Nasr (Nov 23 2026) it cut 0-40s, mid ayah 7, leaving "ghayril
// maghdubi ... aameen" in front of the surah; the measured Fatihah ran to 55.57.
{
  const r = (a: number, b: number) => ({ startSeconds: a, endSeconds: b });
  const fat = [r(0.2, 55.57)];
  const head = snapToFatihahs([r(0, 40)], fat);
  check("a head cut ending inside a Fatihah runs to its end", head.length === 1 && head[0].endSeconds === 55.57, show(head));
  const tail = snapToFatihahs([r(120, 180)], [r(100, 140)]);
  check("a tail cut starting inside a Fatihah starts at its start", tail[0].startSeconds === 100 && tail[0].endSeconds === 180, show(tail));
  const clear = snapToFatihahs([r(0, 12)], [r(30, 80)]);
  check("a cut that never touches a Fatihah is left alone", clear[0].endSeconds === 12, show(clear));
  const whole = snapToFatihahs([r(0, 90)], fat);
  check("a cut already past the Fatihah is left alone", whole[0].endSeconds === 90, show(whole));
}

// ---- which Fatihahs are a rakah's (rakahFatihahs) ----------------------------
// The owner, Nov 22 2026: take a Fatihah out only when it is surely a rakah's.
{
  // One word a second, everywhere but inside the Fatihahs given.
  const wordsAround = (from: number, to: number, fatihahs: { startSeconds: number; endSeconds: number }[]) =>
    Array.from({ length: to - from }, (_, i) => ({ startSeconds: from + i, endSeconds: from + i + 0.6 })).filter(
      (w) => !fatihahs.some((f) => w.startSeconds >= f.startSeconds && w.startSeconds < f.endSeconds),
    );
  const at = (a: number, b: number) => ({ startSeconds: a, endSeconds: b });
  const opening = [at(0, 40)];
  check("a lone Al-Fatihah then the surah goes (a single rakah: the YouTube Ta-Ha, An-Nisa, Al-Fath)",
    rakahFatihahs(opening, wordsAround(0, 200, opening)).length === 1);
  const ending = [at(160, 200)];
  check("a lone Al-Fatihah with nothing of the surah after it stays", rakahFatihahs(ending, wordsAround(0, 200, ending)).length === 0);
  const middle = [at(375, 422)];
  check("a lone Al-Fatihah between two ayat of the surah goes (the Ash-Shu'ara Taraweeh)",
    rakahFatihahs(middle, wordsAround(0, 773, middle)).length === 1);
  const thin = [at(240, 290)];
  check("…but not with only a few words of the surah after it",
    rakahFatihahs(thin, wordsAround(0, 290 + FATIHAH_ALONE_WORDS_AROUND - 5, thin)).length === 0);
  const two = [at(0, 70), at(231, 291)];
  check("two in one recording is a prayer: both go, the one at the start too",
    rakahFatihahs(two, wordsAround(0, 400, two)).length === 2);
}

console.log(failures === 0 ? "\nAll checks passed." : `\n${failures} check(s) failed.`);
process.exit(failures === 0 ? 0 : 1);
