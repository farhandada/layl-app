/**
 * Does a cut leave every ayah whole?
 *
 * One question asked of every cut, however it was made — a rakah's Fatihah
 * taken out on import, the rukuh and sujood between rakahs, a talk trim, a
 * cut made by hand. Each of those has its own rules for where an edge goes,
 * and each rule was written after a case it got wrong (CLAUDE.md, "A cut is
 * made on measured times or not made unasked"): a fused "yushrikun + Allahu
 * akbar", a held "ghaffar" whose fade looked like the sound dying, an
 * "al-hisab" the measurer never placed. Patching each rule after it is heard
 * failing means the next new shape is found by the owner's ear. This is the
 * check that does not care which rule placed the edge.
 *
 * It reads three things, all measured, none whisper's:
 *  - **the sound at each edge** (`edgeInSound`), on the side that is kept: an
 *    edge where the voice is still up cuts a sound in half, whatever it is.
 *  - **words of the surah inside the cut or across an edge** (`surahInside`,
 *    `wordAcrossEdge`): a placed word the cut takes is recitation gone.
 *  - **the ayah either side** (`endsMidAyah`, `resumesMidAyah`): the surah's
 *    last placed word before the cut must end its ayah, and its first after a
 *    join must open one — or carry straight on from the word before.
 *
 * "hard" is a place to listen first; "soft" is probably fine and listed so it
 * can be heard. A flag never moves an edge.
 */
import { placeWords, type PlacedWord } from "@/lib/detect-ayah";
import { arabicWords, similarity } from "@/lib/arabic";
import { wordsToLines, type CtcWord } from "@/lib/measured-words";
import type { TranscriptSegment } from "@/lib/detect-audio";
import { ENVELOPE_RATE, backgroundLevel, voiceLevel } from "@/lib/audio-onset";
import { loadBySurah } from "@/lib/quran-corpus";

export type CheckWord = {
  startSeconds: number;
  endSeconds: number;
  /** The token as measured, normalised and joined (`arabicWords(...).join("")`). */
  text: string;
  /** Where it sits in the Qur'an, or null if the matcher could not place it. */
  placed: PlacedWord | null;
};

export type CutIssue = {
  kind: "edgeInSound" | "surahInside" | "wordAcrossEdge" | "endsMidAyah" | "resumesMidAyah" | "dhikrKept";
  severity: "hard" | "soft";
  at: number;
  detail: string;
};

/** Under the voice by this much and the sound has died — the rukuh cut's bar. */
export const EDGE_QUIET_DB = 20;
/**
 * Within this much of the voice and the edge is in the middle of a sound, not
 * a fade. Between the two is soft: a hall's reverb sits 15-19 dB under the
 * voice on most Taraweeh nights (the first run of this check, Nov 29 2026,
 * put 110 of 170 edges there, the owner-approved Az-Zumar 39:5 among them).
 */
export const EDGE_LOUD_DB = 10;
/** Or this close to the room's own floor near the edge, and it is a pause. */
const EDGE_FLOOR_DB = 6;
/** The kept side of an edge is read over this long: 100 ms. */
const EDGE_FRAMES = 10;
const VOICE_WINDOW_SECONDS = 30;
const FLOOR_WINDOW_SECONDS = 3;
/** How far from an edge the surah's neighbouring word is looked for. */
const NEIGHBOUR_SECONDS = 25;
/**
 * A word overlapping an edge by less than this is CTC's frame rounding, not a
 * word cut in half; the sound check covers whether anything is really there.
 */
const ACROSS_SLACK_SECONDS = 0.15;
/** An opening cut starts within this of 0; its far side may be any ayah. */
const OPENING_SECONDS = 1;
/**
 * Missing letters accounted for by tokens heard in the kept audio. A fused
 * token's surplus ("ورسليهزوا" placed as "ورسلي") or unplaced tokens beside
 * it covering this share of the ayah's missing letters say the words were
 * said and kept; less is a place to listen.
 */
const COVERED_SHARE = 0.85;
const HEARD_SHARE = 0.4;
/**
 * The words of the prayer itself as the CTC model writes them, normalised:
 * "akbar" and its fused shapes, "sami'a … hamidah", rukuh's and sujood's
 * tasbih. The rukuh-cut tool's list, which met these in production.
 */
const DHIKR = /اكبر|كبر$|حمده|حمد[هة]?$|^سمع|سبحان|العظيم$|الاعلي$|امين|ضالين|ضالي/;
/** How far past a join's end kept dhikr is looked for. */
const DHIKR_SECONDS = 8;
/** What makes a placed word the surah's, not a stray: this many of its words within this long. */
const RUN_WORDS = 3;
const RUN_SECONDS = 10;
/** Whisper's words for a takbir's or rukuh's last or first word, normalised. */
const PRAYER_HEARD = /^(اكبر|سمع|حمده?)$/;
/** How alike the words heard at a join must read to the ayah's own. */
const HEARD_SIMILARITY = 0.7;
/** How far inside a cut its edge's missing words are looked for, and how alike they must read. */
const SPELLED_SECONDS = 15;
const SPELLED_SIMILARITY = 0.5;
const SPELLED_GAP_SECONDS = 1.5;
/** Two of the surah's words this close inside a cut are recitation, not a stray. */
const RUN_GAP_SECONDS = 4;

function inSurah(p: PlacedWord | null, surah: number | null): p is PlacedWord {
  if (!p) return false;
  return surah === null ? p.surah !== 1 : p.surah === surah;
}

function frames(env: ArrayLike<number>, a: number, b: number): number[] {
  const out: number[] = [];
  for (let k = Math.max(0, a); k < Math.min(env.length, b); k++) out.push(env[k]);
  return out;
}

function mean(xs: number[]): number {
  return xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : -100;
}

/** Continues: the word straight after `p` in its ayah, or the next ayah's opening. */
function follows(p: PlacedWord, n: PlacedWord): boolean {
  if (n.surah !== p.surah) return false;
  if (n.ayah === p.ayah && n.wordOfAyah === p.wordOfAyah + 1) return true;
  return p.lastOfAyah && n.firstOfAyah;
}

function ayahWords(p: PlacedWord): string[] {
  return loadBySurah().get(p.surah)?.[p.ayah - 1]?.words ?? [];
}

/** Seconds per letter over the surah's placed words: the median, so held notes don't set it. */
function lettersPace(words: CheckWord[], surah: number | null): number | null {
  const xs = words
    .filter((w) => inSurah(w.placed, surah) && w.text.length >= 3 && w.endSeconds > w.startSeconds)
    .map((w) => (w.endSeconds - w.startSeconds) / w.text.length)
    .sort((a, b) => a - b);
  return xs.length >= 20 ? xs[Math.floor(xs.length / 2)] : null;
}

const letters = (ws: string[]) => ws.reduce((n, w) => n + w.length, 0);

/**
 * Every issue with one cut. `words` is the whole recording in original
 * offsets, in order; `surah` the surah it is filed under (null: any but
 * Al-Fatihah); `env` its loudness envelope, or null to skip the sound check.
 * `kept(t)` says whether original time `t` is heard in the render.
 */
export function checkCut(
  cut: { start: number; end: number },
  words: CheckWord[],
  surah: number | null,
  env: ArrayLike<number> | null,
  kept: (t: number) => boolean,
  durationSeconds: number,
  /**
   * Ayat this cut is meant to take, only partly recited at a clip's edge
   * (lib/partial-ayat.ts): their words inside it are the point, not a loss.
   */
  taking: readonly { surah: number; ayah: number }[] = [],
): CutIssue[] {
  const issues: CutIssue[] = [];
  const hasStart = cut.start > 0.05;
  const hasEnd = cut.end < durationSeconds - 0.05;
  const join = cut.start > OPENING_SECONDS && hasEnd;

  if (env) {
    for (const [edge, live, side] of [[cut.start, hasStart, -1], [cut.end, hasEnd, 1]] as const) {
      if (!live) continue;
      const f = Math.round(edge * ENVELOPE_RATE);
      const level = mean(side < 0 ? frames(env, f - EDGE_FRAMES, f) : frames(env, f, f + EDGE_FRAMES));
      const voice = voiceLevel(frames(env, f - VOICE_WINDOW_SECONDS * ENVELOPE_RATE, f + VOICE_WINDOW_SECONDS * ENVELOPE_RATE));
      const floor = backgroundLevel(frames(env, f - FLOOR_WINDOW_SECONDS * ENVELOPE_RATE, f + FLOOR_WINDOW_SECONDS * ENVELOPE_RATE));
      if (level <= voice - EDGE_QUIET_DB || level <= floor + EDGE_FLOOR_DB) continue;
      issues.push({
        kind: "edgeInSound",
        severity: level > voice - EDGE_LOUD_DB ? "hard" : "soft",
        at: edge,
        detail: `${(voice - level).toFixed(0)} dB under the voice, ${(level - floor).toFixed(0)} over the floor`,
      });
    }
  }

  // The surah's words inside: a run of them is recitation; one alone among
  // dhikr is more often the matcher giving "sami'a" an ayah (2:181).
  const taken = (p: PlacedWord) => taking.some((t) => t.surah === p.surah && t.ayah === p.ayah);
  const inside = words.filter((w) => inSurah(w.placed, surah) && !taken(w.placed) && w.startSeconds >= cut.start && w.endSeconds <= cut.end);
  if (inside.length) {
    const run = inside.some((w, i) => i > 0 && w.startSeconds - inside[i - 1].endSeconds < RUN_GAP_SECONDS &&
      Math.abs(w.placed!.ayah - inside[i - 1].placed!.ayah) <= 1);
    const p = [...new Set(inside.map((w) => `${w.placed!.surah}:${w.placed!.ayah}`))];
    issues.push({ kind: "surahInside", severity: run ? "hard" : "soft", at: inside[0].startSeconds, detail: `${inside.length} word(s): ${p.slice(0, 5).join(", ")}` });
  }
  for (const edge of [hasStart ? cut.start : null, hasEnd ? cut.end : null]) {
    if (edge === null) continue;
    const w = words.find((x) => inSurah(x.placed, surah) && x.startSeconds < edge - ACROSS_SLACK_SECONDS && x.endSeconds > edge + ACROSS_SLACK_SECONDS);
    if (w) issues.push({ kind: "wordAcrossEdge", severity: "hard", at: edge, detail: `${w.placed!.surah}:${w.placed!.ayah} word ${w.placed!.wordOfAyah + 1}, ${w.startSeconds.toFixed(2)}-${w.endSeconds.toFixed(2)}` });
  }

  // The surah's words either side, in what is kept.
  const before = words.filter((w) => w.endSeconds <= cut.start + ACROSS_SLACK_SECONDS && w.startSeconds >= cut.start - NEIGHBOUR_SECONDS && kept(w.startSeconds));
  const after = words.filter((w) => w.startSeconds >= cut.end - ACROSS_SLACK_SECONDS && w.startSeconds <= cut.end + NEIGHBOUR_SECONDS && kept(w.startSeconds));
  // The surah's word beside a cut must have the surah's words around it: one
  // the matcher gave the surah from inside a rukuh's dhikr is a stray, and
  // reading where the recitation stopped off it refused a sound Fatihah cut
  // after Ahmed Ali's 5:95 (Nov 30 2026). Three within ten seconds, as
  // `rukuhCuts` asks of a rakah's last word.
  const surahTimes = words.filter((w) => inSurah(w.placed, surah)).map((w) => w.startSeconds);
  const inRun = (w: CheckWord, dir: -1 | 1) =>
    surahTimes.filter((t) => (dir < 0 ? t <= w.startSeconds && t >= w.startSeconds - RUN_SECONDS : t >= w.startSeconds && t <= w.startSeconds + RUN_SECONDS)).length >= RUN_WORDS;
  const lastI = before.map((w) => inSurah(w.placed, surah) && inRun(w, -1)).lastIndexOf(true);
  const firstI = after.findIndex((w) => inSurah(w.placed, surah) && inRun(w, 1));
  const P = lastI >= 0 ? before[lastI] : null;
  const N = firstI >= 0 ? after[firstI] : null;

  // The prayer's own words left at a join: a takbir, "sami'a Allahu liman
  // hamidah", the Fatihah's last words (Gebril's An-Nahl kept "wa lad-dallin
  // … aameen" after one, Nov 29 2026). Not an ayah cut off, so never hard and never a reason to refuse
  // a cut, but the owner hears it at every rakah it is left in (Nov 29 2026).
  const dhikrNear = [
    ...(hasStart ? before.slice(lastI + 1) : []),
    ...(hasEnd ? after.slice(0, firstI >= 0 ? firstI : after.length).filter((w) => w.startSeconds < cut.end + DHIKR_SECONDS) : []),
  ].filter((w) => (!w.placed && DHIKR.test(w.text)) || (surah !== 1 && w.placed?.surah === 1));
  if (dhikrNear.length) {
    issues.push({ kind: "dhikrKept", severity: "soft", at: dhikrNear[0].startSeconds, detail: dhikrNear.map((w) => w.text).join(" ") });
  }
  if (P && N && follows(P.placed!, N.placed!)) return issues;

  // What could be the missing words, heard and kept: the placed token's own
  // surplus letters, unplaced tokens between it and the edge, and — since the
  // measurer leaves a held or fused last word with no token at all ("haqqa"
  // of 18:98, Nov 28) — voice in the kept gap, as letters at the reciter's own
  // pace. Text alone flagged 23 such edges as hard on its first run.
  const pace = lettersPace(words, surah);
  const voicedLetters = (a: number, b: number) => {
    if (!env || !pace || b <= a) return 0;
    const fa = Math.round(a * ENVELOPE_RATE), fb = Math.round(b * ENVELOPE_RATE);
    const voice = voiceLevel(frames(env, fa - VOICE_WINDOW_SECONDS * ENVELOPE_RATE, fb + VOICE_WINDOW_SECONDS * ENVELOPE_RATE));
    let n = 0;
    for (let k = fa; k < fb; k++) if (env[k] > voice - EDGE_QUIET_DB && kept(k / ENVELOPE_RATE)) n++;
    return n / ENVELOPE_RATE / pace;
  };
  // The missing words, said inside the cut. The measurer often can't place
  // them — Ahmed Ali's "wallahu 'azizun dhu-ntiqam", the end of 5:95, came
  // out as "وللّ ومعزيز اذو انتقام" and went with a rukuh cut (Nov 29 2026)
  // while the counts above read the fading voice before the edge as heard.
  // So the tokens just inside the cut are read against the missing text.
  const inCut = (edge: number, side: "from" | "to") =>
    side === "from"
      ? words.filter((w) => w.startSeconds >= edge - ACROSS_SLACK_SECONDS && w.startSeconds < Math.min(cut.end, edge + SPELLED_SECONDS))
      : words.filter((w) => w.endSeconds <= edge + ACROSS_SLACK_SECONDS && w.endSeconds > Math.max(cut.start, edge - SPELLED_SECONDS)).reverse();
  // `tokens` run outward from the edge (reversed on the "to" side), so the
  // ones taken are read back in recited order before comparing.
  // Some of the missing words may be heard and kept, unplaced, before the
  // edge ("الله به" for "Allahu minhu" above), so every run of them that
  // reaches the cut is tried: the ayah's last words on the start side, its
  // first words on the end side.
  const spelledInside = (missing: string[], tokens: CheckWord[], reversed = false) => {
    for (let k = 0; k < missing.length; k++) {
      const run = reversed ? missing.slice(0, missing.length - k) : missing.slice(k);
      if (spelledAs(run, tokens, reversed)) return true;
    }
    return false;
  };
  const spelledAs = (missing: string[], tokens: CheckWord[], reversed: boolean) => {
    const want = missing.join("");
    if (want.length < 3) return false;
    const taken: CheckWord[] = [];
    let length = 0;
    // Recitation carried on runs without a long break: the first token close
    // to the edge, each next close to the last. Gebril's Yunus says 10:10's
    // own "al-hamdu lillahi rabbil 'alamin", then, four seconds on, the
    // Fatihah's; read across the gap the Fatihah spelled 10:10's ending.
    let at = reversed ? cut.end : cut.start;
    for (const t of tokens) {
      const gap = reversed ? at - t.endSeconds : t.startSeconds - at;
      if (gap > SPELLED_GAP_SECONDS) break;
      at = reversed ? t.startSeconds : t.endSeconds;
      // Fatihah or dhikr placed elsewhere ends the search: the surah is behind it.
      if (t.placed && !inSurah(t.placed, surah)) break;
      taken.push(t);
      length += t.text.length;
      if (length >= want.length * 0.8) break;
    }
    if (!taken.length) return false;
    const got = (reversed ? [...taken].reverse() : taken).map((x) => x.text).join("");
    return similarity(got, want) >= SPELLED_SIMILARITY;
  };
  const grade = (missing: string[], heard: number): "ok" | "soft" | "hard" => {
    const need = letters(missing);
    if (!need) return "ok";
    if (heard >= need * COVERED_SHARE) return "ok";
    return heard >= need * HEARD_SHARE ? "soft" : "hard";
  };
  if (P && hasStart && !P.placed!.lastOfAyah) {
    const ws = ayahWords(P.placed!);
    const surplus = Math.max(0, P.text.length - (ws[P.placed!.wordOfAyah]?.length ?? P.text.length));
    const unplaced = before.slice(lastI + 1).filter((w) => !w.placed);
    const heard = surplus + Math.max(letters(unplaced.map((w) => w.text)), voicedLetters(P.endSeconds, cut.start));
    const missing = ws.slice(P.placed!.wordOfAyah + 1);
    const inside = spelledInside(missing, inCut(cut.start, "from"));
    const g = inside ? "hard" : grade(missing, heard);
    if (g !== "ok") issues.push({ kind: "endsMidAyah", severity: g, at: cut.start, detail: `last heard ${P.placed!.surah}:${P.placed!.ayah} word ${P.placed!.wordOfAyah + 1} of ${ws.length}${inside ? ", the rest inside the cut" : ""}` });
  }
  if (N && join && !N.placed!.firstOfAyah) {
    const ws = ayahWords(N.placed!);
    const surplus = Math.max(0, N.text.length - (ws[N.placed!.wordOfAyah]?.length ?? N.text.length));
    const unplaced = after.slice(0, firstI).filter((w) => !w.placed);
    const heard = surplus + Math.max(letters(unplaced.map((w) => w.text)), voicedLetters(cut.end, N.startSeconds));
    const missing = ws.slice(0, N.placed!.wordOfAyah);
    const inside = spelledInside(missing, inCut(cut.end, "to"), true);
    const g = inside ? "hard" : grade(missing, heard);
    if (g !== "ok") issues.push({ kind: "resumesMidAyah", severity: g, at: cut.end, detail: `first heard ${N.placed!.surah}:${N.placed!.ayah} word ${N.placed!.wordOfAyah + 1} of ${ws.length}${inside ? ", the start inside the cut" : ""}` });
  }
  return issues;
}

/**
 * A recording's measured words (`ctc_words.py` output), each with where the
 * matcher placed it. Placed over the whole recording, never a window: a
 * placement is context, and a short window may not reproduce it.
 */
export function wordsForCheck(raw: CtcWord[]): CheckWord[] {
  return wordsForCheckFromLines(wordsToLines(raw));
}

/** The same, from measured lines (`measureWords`), as the import pipeline holds them. */
export function wordsForCheckFromLines(lines: TranscriptSegment[]): CheckWord[] {
  const words = lines.flatMap((l) => l.words ?? []);
  const toks: { i: number; t: string }[] = [];
  words.forEach((w, i) => arabicWords(w.text).forEach((t) => toks.push({ i, t })));
  const placed = placeWords(toks.map((x) => x.t));
  const out: CheckWord[] = words.map((w) => ({
    startSeconds: w.startSeconds,
    endSeconds: w.endSeconds ?? w.startSeconds,
    text: arabicWords(w.text).join(""),
    placed: null,
  }));
  // A fused token's last placed piece is what reaches the edge.
  toks.forEach(({ i }, k) => { if (placed[k]) out[i].placed = placed[k]; });
  return out;
}

/** The issues no hearing can clear: recitation inside the cut, or an ayah left short with nothing heard to finish it. */
export function blocksOutright(i: CutIssue): boolean {
  return i.severity === "hard" && (i.kind === "surahInside" || i.kind === "endsMidAyah" || i.kind === "resumesMidAyah");
}

/** The issues hearing the join can clear: an edge in sound, or a word that seems to cross it. */
export function needsHearing(i: CutIssue): boolean {
  return i.severity === "hard" && (i.kind === "edgeInSound" || i.kind === "wordAcrossEdge");
}

/**
 * Whether what is heard either side of a join lines up with the text: the
 * kept side before ends on its ayah's last word, the kept side after opens on
 * an ayah's first word. `before`/`after` are transcripts of a few seconds of
 * kept audio either side (null where there is no such side: an opening cut,
 * a tail cut). `prev`/`next` are the surah's placed words nearest the cut.
 */
export function joinReadsWhole(
  before: string | null,
  after: string | null,
  prev: PlacedWord | null,
  next: PlacedWord | null,
): { beforeOk: boolean; afterOk: boolean } {
  const ayah = (p: PlacedWord) => loadBySurah().get(p.surah)?.[p.ayah - 1]?.words ?? [];
  // Two words either side, not one: 9:112's "at-ta'ibun" and its second word
  // "al-'abidun" are 0.62 alike, and a cut that took the first passed as
  // opening the ayah (Nov 30 2026). One, two or three heard words are tried
  // against the corpus's two, since "يا أيها" is one corpus word and two of
  // whisper's, and a fused pair is one of whisper's.
  const close = (heard: string[], want: string[]) => {
    const target = want.join("");
    if (!target) return false;
    for (let n = 1; n <= 3 && n <= heard.length; n++) {
      if (similarity(heard.slice(0, n).join(""), target) >= HEARD_SIMILARITY) return true;
    }
    return false;
  };
  const b = before === null ? null : arabicWords(before);
  const a = after === null ? null : arabicWords(after);
  // A side that ends (or opens) on the prayer's own words clips no ayah: a
  // Fatihah cut kept after a rukuh that wasn't cut has a takbir before it.
  const prayer = (w?: string) => !!w && PRAYER_HEARD.test(w);
  return {
    beforeOk: b === null || b.length === 0 || prayer(b.at(-1)) || (!!prev && close([...b].reverse(), [...ayah(prev).slice(-2)].reverse())),
    afterOk: a === null || a.length === 0 || prayer(a[0]) || (!!next && close(a, ayah(next).slice(0, 2))),
  };
}

/**
 * The surah's placed words nearest a cut, either side: the last one begun
 * before it, and the first one ending after it. A word reaching across an edge
 * counts for its side — it is the one whose ending or opening is in question.
 */
export function nearestPlaced(words: CheckWord[], cut: { start: number; end: number }): { prev: PlacedWord | null; next: PlacedWord | null } {
  const ok = (w: CheckWord) => !!w.placed && w.placed.surah !== 1;
  const prev = [...words].reverse().find((w) => ok(w) && w.startSeconds < cut.start && w.startSeconds >= cut.start - NEIGHBOUR_SECONDS)?.placed ?? null;
  const next = words.find((w) => ok(w) && w.endSeconds > cut.end + ACROSS_SLACK_SECONDS && w.startSeconds <= cut.end + NEIGHBOUR_SECONDS)?.placed ?? null;
  return { prev, next };
}
