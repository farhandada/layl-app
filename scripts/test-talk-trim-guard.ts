/**
 * Does the talk trim's guard keep every cut off the recitation?
 *
 *   pnpm test:talk-guard
 *
 * Built on the failure that bought it (Nov 23 2026): a YouTube Al-Qalam by
 * Youssef Gebril came in with 0:00-0:10 cut as talk, which was the Basmala and
 * the held "نٓ" of ayah 1. The fixture is that recording's first 75 seconds as
 * the CTC model measured them — "بسم الله الرح", then nothing for eight
 * seconds, then "والقلم" — and its loudness envelope. Everything else here is
 * the same recording with talk put in front of or after it, so the one real
 * transcript carries every case, and each case says what the old plan did.
 */
import fs from "node:fs";
import path from "node:path";
import { guardTalkCuts, type GuardWord } from "@/lib/talk-trim-guard";
import { ENVELOPE_RATE } from "@/lib/audio-onset";

type Fixture = { words: GuardWord[]; env: number[] };
const fx = JSON.parse(
  fs.readFileSync(path.join(process.cwd(), "scripts/fixtures/talk-guard-qalam.json"), "utf8"),
) as Fixture;
const QALAM = 68;
const DURATION = fx.env.length / ENVELOPE_RATE;

let failures = 0;
function check(name: string, ok: boolean, detail = "") {
  console.log(`${ok ? "ok  " : "FAIL"}  ${name}${detail ? `  — ${detail}` : ""}`);
  if (!ok) failures++;
}
const show = (cuts: { startSeconds: number; endSeconds: number }[]) =>
  cuts.length ? cuts.map((c) => `${c.startSeconds.toFixed(2)}-${c.endSeconds.toFixed(2)}`).join(", ") : "no cut";

/** The recording shifted later by `by` seconds, with silence in front. */
function shifted(by: number, words = fx.words, env = fx.env) {
  const pad = Math.round(by * ENVELOPE_RATE);
  return {
    words: words.map((w) => ({ ...w, startSeconds: w.startSeconds + by, endSeconds: w.endSeconds + by })),
    env: [...new Array(pad).fill(-80), ...env],
  };
}

/** Talk: unplaceable speech at voice level over [from, to). */
function talk(env: number[], from: number, to: number, words: GuardWord[]) {
  const text = ["السلام", "عليكم", "ورحمة", "الله", "وبركاته", "اهلا", "وسهلا", "بكم", "في", "هذه", "القناة", "المباركة"];
  const out: GuardWord[] = [];
  const step = (to - from) / text.length;
  text.forEach((t, i) => out.push({ text: t, startSeconds: from + i * step, endSeconds: from + (i + 0.8) * step }));
  for (let f = Math.round(from * ENVELOPE_RATE); f < Math.round(to * ENVELOPE_RATE); f++) env[f] = -22;
  return [...out, ...words].sort((a, b) => a.startSeconds - b.startSeconds);
}

// 1. The failure itself: what planTalkTrim asked for on Nov 23.
{
  const cuts = guardTalkCuts({ cuts: [{ startSeconds: 0, endSeconds: 10 }], words: fx.words, env: fx.env, surahNumber: QALAM, durationSeconds: DURATION });
  check("the real Al-Qalam keeps its Basmala and its نٓ (was cut 0-10)", cuts.length === 0, show(cuts));
}

// 2. Talk in front of it, ending 5s before the Basmala. Whisper-style overshoot:
//    the plan reaches into the recitation, as it did on Nov 23.
{
  const s = shifted(20);
  const words = talk(s.env, 2, 15, s.words);
  const cuts = guardTalkCuts({ cuts: [{ startSeconds: 0, endSeconds: 30 }], words, env: s.env, surahNumber: QALAM, durationSeconds: DURATION + 20 });
  const end = cuts[0]?.endSeconds ?? 0;
  check("talk before the Basmala is cut, and only up to the Basmala", cuts.length === 1 && end >= 15 && end <= 20.1, show(cuts));
}

// 3. The same talk, but the model heard no Basmala: a recording from ayah 1
//    with nothing to confirm where it opens keeps its front.
{
  const s = shifted(20, fx.words.filter((w) => w.startSeconds >= 5));
  const words = talk(s.env, 2, 15, s.words);
  const cuts = guardTalkCuts({ cuts: [{ startSeconds: 0, endSeconds: 30 }], words, env: s.env, surahNumber: QALAM, durationSeconds: DURATION + 20 });
  check("from ayah 1 with no opener measured, the front is left alone", cuts.length === 0, show(cuts));
}

// 4. An excerpt from inside the surah (ayah 4 on), talk in front: cut up to the
//    pause before its first word, never into it.
{
  const fromAyah4 = fx.words.filter((w) => w.startSeconds >= 18.3);
  const first = fromAyah4[0].startSeconds;
  const env = fx.env.slice();
  for (let f = 0; f < Math.round((first - 0.6) * ENVELOPE_RATE); f++) env[f] = -80;
  const words = talk(env, 2, first - 4, fromAyah4);
  const cuts = guardTalkCuts({ cuts: [{ startSeconds: 0, endSeconds: first + 6 }], words, env, surahNumber: QALAM, durationSeconds: DURATION });
  const end = cuts[0]?.endSeconds ?? 0;
  check(`a mid-surah excerpt is cut to just before its first word (${first.toFixed(1)}s)`, cuts.length === 1 && end > first - 4 && end <= first, show(cuts));
}

// 5. Talk after the recitation: the tail cut starts after the last word heard.
{
  const last = fx.words[fx.words.length - 1].endSeconds;
  const env = [...fx.env, ...new Array(4 * ENVELOPE_RATE).fill(-80), ...new Array(10 * ENVELOPE_RATE).fill(-80)];
  const words = talk(env, DURATION + 4, DURATION + 14, fx.words);
  const total = env.length / ENVELOPE_RATE;
  const cuts = guardTalkCuts({ cuts: [{ startSeconds: last - 8, endSeconds: total }], words, env, surahNumber: QALAM, durationSeconds: total });
  const start = cuts[0]?.startSeconds ?? -1;
  check(`a tail cut planned 8s early starts after the last word (${last.toFixed(1)}s)`, cuts.length === 1 && start >= last, show(cuts));
}

// 6. A word the model couldn't place, run on from the last ayah word (a
//    mangled final word): kept with the recitation.
{
  const lastOwn = fx.words[fx.words.length - 1];
  const extra: GuardWord = { text: "قزمطر", startSeconds: lastOwn.endSeconds + 0.4, endSeconds: lastOwn.endSeconds + 1.4 };
  const env = [...fx.env, ...new Array(6 * ENVELOPE_RATE).fill(-80)];
  for (let f = Math.round(extra.startSeconds * ENVELOPE_RATE); f < Math.round(extra.endSeconds * ENVELOPE_RATE); f++) env[f] = -20;
  const total = env.length / ENVELOPE_RATE;
  const cuts = guardTalkCuts({ cuts: [{ startSeconds: lastOwn.endSeconds + 0.2, endSeconds: total }], words: [...fx.words, extra], env, surahNumber: QALAM, durationSeconds: total });
  const start = cuts[0]?.startSeconds ?? total;
  check("an unplaced word run on from the last ayah stays in", start >= extra.endSeconds, show(cuts));
}

// 7. No word of the surah measured at all: nothing is cut.
{
  const cuts = guardTalkCuts({ cuts: [{ startSeconds: 0, endSeconds: 10 }], words: fx.words, env: fx.env, surahNumber: 2, durationSeconds: DURATION });
  check("filed under a surah the words don't place in, nothing is cut", cuts.length === 0, show(cuts));
}

console.log(failures ? `\n${failures} FAILED` : "\nall passed");
process.exit(failures ? 1 : 0);
