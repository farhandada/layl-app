/**
 * Skip breaks: jump over the stretches of a recording that are not the
 * surah — in a Taraweeh recording, the Al-Fatihah that opens each rakah and
 * the quiet round it; anywhere, a long silence. Asked for in Nov 2026 as
 * "skip dhikr & silence", and called Skip gaps until the owner found that
 * name didn't say what it does.
 *
 * Pure, so the rules can be tested without audio (`pnpm test:gap-skip`).
 *
 * **A gap in the timeline is somewhere to look, never something to skip.**
 * Until Nov 21 2026 it was skipped on sight: any stretch of 10s or more that
 * no ayah accounted for, with the ayat either side following on. That day
 * every such stretch in production was listed (84, on 76 of 1,151 recordings)
 * and 22 were cut out of the audio and their words measured:
 *
 *  - Between ayah n and n+1, 10 to 27s (33 in production, 12 heard): every
 *    one was the surah. Most were **the reciter saying the ayah again** —
 *    Maher Al Meaqli recites Al-Hashr 21 twice, Hud 16 twice, Ahmad Al-Ajmy
 *    An-Nisa 56 twice — and the timeline holds one of the two, so the other
 *    looks exactly like a gap with n and n+1 either side of it. All studio
 *    recordings, which have no breaks at all.
 *  - After the last ayah (17, 6 heard): Abu Bakr Al Shatri's Al-Mulk was its
 *    last ayah recited a second time. Three were silence. Two were nothing
 *    at all: the file's header claims more audio than it holds (Maher's
 *    Al-Insan says 449s and decodes to 300.6s), so the "gap" is past the end.
 *  - Before ayah 1 (34, 2 heard, none with a Basmala line): the reciter's
 *    isti'adha and Basmala.
 *  - The real ones, on the six-rakah Al-Baqarah: four of 51 to 60s, each a
 *    whole Al-Fatihah. And on two of the four the next ayah's own first
 *    words were inside the gap — its stored start is six seconds late — so
 *    even a real break, skipped by the timeline's edges, clipped the surah.
 *
 * It was on by default the whole time. For some hours the rule was a bound
 * (30s between two ayat, nothing else), which took every false one out and
 * proved nothing. Now a gap is only a **candidate** (`breakCandidates`), and what is
 * skipped is what `confirmBreaks` can account for: everything that can be
 * heard in it (lib/break-check.ts measures the words, with the CTC model
 * forced alignment uses, and the sound level beside them) is either part of
 * an Al-Fatihah or it ends the break. A break is a run of at least
 * MIN_BREAK_SECONDS holding nothing else — Al-Fatihah, or quiet. One
 * unexplained word or one unexplained stretch of sound, and it stops there:
 * that may be the surah, and all twelve repeats above are refused by exactly
 * that.
 *
 * **Sound as well as words, and that is not belt and braces.** The first
 * version asked the words alone, and called 12 seconds of Maher Al Meaqli's
 * Al-Ma'idah "quiet" that were ayah 29 at full voice: he says it twice, both
 * inside one of the model's thirty-second windows, and the model wrote it
 * once and stayed silent through the other. A model that has learnt the
 * Qur'an's text can leave out a repeat. No words is not no recitation; a
 * level meter has no such opinion. Caught by listening to the stretch before
 * anything was stored.
 *
 * The verdicts are stored on the timeline (`breaks`), so the phone is handed
 * a list and decides nothing. A timeline never checked has no breaks.
 */

export type GapAyah = { ayah: number; startSeconds: number; endSeconds: number };

/**
 * The shortest stretch worth looking at, and the shortest confirmed run
 * skipped. Shorter is a breath, or a mujawwad reciter's pause between ayat,
 * which is part of the recitation.
 */
export const MIN_BREAK_SECONDS = 10;

/**
 * The shortest silence skipped, wherever it is — the opening, between two
 * ayat, the end. The owner's line, Nov 22 2026: "it depends how long it is …
 * 15 plus seconds, I think that's sufficient enough to skip". An Al-Fatihah
 * between rakahs keeps MIN_BREAK_SECONDS; it is never as short as that
 * anyway. Every silence break in production then was 10 to 14s at the end of
 * a file, so this took all seven off.
 */
export const MIN_QUIET_SECONDS = 15;

/** Landing this far before the next word, so its first sound isn't clipped. */
export const LAND_BEFORE_SECONDS = 0.4;

/**
 * Not worth a jump: already nearly there. Also what keeps a seek that lands
 * a hair early from being skipped again.
 */
const MIN_JUMP_SECONDS = 2;

/** How much of a break an Al-Fatihah has to fill for the break to be called one. */
const FATIHAH_SHARE_SECONDS = 5;

/** Voice this far outside a Fatihah's words is still its own. */
const FATIHAH_VOICE_MARGIN_SECONDS = 0.6;

/** A sound shorter than this is a click, not a voice. */
export const MIN_SOUND_SECONDS = 0.25;

/** The shortest quiet counted as one of a reciter's pauses: under it is a breath. */
export const PAUSE_MIN_SECONDS = 2;

/**
 * How many times the recording's own median pause a silence between two ayat
 * must be before it is a break rather than the reciter's pacing.
 *
 * A mujawwad reciter pauses as part of the recitation, and for long. Measured
 * from whole-file levels, Nov 22 2026 (pauses of 2s and over, median / longest):
 * Mustafa Ismail's mujawwad Al-Qiyamah 8.1s / 12.5s, seven of them 10s or
 * more and every one between two ayat, in a recording that is half quiet;
 * Abdulbasit's mujawwad Al-Qiyamah 3.5 / 5.2; Abualnaja's six-rakah Al-Baqarah
 * 4.3 / 10.7; his Ash-Shu'ara 3.6 / 3.6. At 3x the first asks for 24s, so his
 * pauses play, and the others ask for 10.5 to 13 — next to the 10s floor, so
 * a murattal recording is judged as before.
 */
export const PAUSE_STANDS_OUT = 3;

/**
 * The shortest silence between two ayat that is skipped, given every pause
 * (PAUSE_MIN_SECONDS or longer) the recording holds.
 */
export function quietBreakBar(pauses: number[]): number {
  const long = pauses.filter((p) => p >= PAUSE_MIN_SECONDS).sort((a, b) => a - b);
  if (long.length === 0) return MIN_QUIET_SECONDS;
  return Math.max(MIN_QUIET_SECONDS, PAUSE_STANDS_OUT * long[Math.floor(long.length / 2)]);
}

type Range = { startSeconds: number; endSeconds: number };

/** A stretch no ayah accounts for. Somewhere to look. */
export type BreakCandidate = Range & {
  /** Before the first ayah, between two, or after the last. */
  where: "opening" | "between" | "ending";
};

/** A stretch shown, by its own words, not to be the surah. What is skipped. */
export type ConfirmedBreak = Range & {
  /** An Al-Fatihah (with whatever quiet is round it), or no words at all. */
  holds: "fatihah" | "quiet";
};

/**
 * Where a break could be: every stretch of MIN_BREAK_SECONDS or more that the
 * timeline leaves unaccounted for.
 *
 * `durationSeconds` must be the audio's real length, decoded — not the stored
 * figure, which is the file header's and was 148 seconds too long on one
 * recording and 733 on another.
 */
export function breakCandidates(ayat: GapAyah[], durationSeconds: number): BreakCandidate[] {
  if (ayat.length === 0) return [];
  const sorted = [...ayat].sort((a, b) => a.startSeconds - b.startSeconds);
  const out: BreakCandidate[] = [];

  // Before the opening, where the timeline starts at the surah's start. One
  // that begins at ayah 7 has lost its opening, and the "gap" is the opening.
  const first = sorted[0];
  if (first.ayah <= 1 && first.startSeconds >= MIN_BREAK_SECONDS) {
    out.push({ startSeconds: 0, endSeconds: first.startSeconds, where: "opening" });
  }

  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1];
    const next = sorted[i];
    if (next.startSeconds - prev.endSeconds < MIN_BREAK_SECONDS) continue;
    // Ayat missing between them may be the stretch itself. The words would
    // say so too; this is the guard that needs no audio, kept beside it.
    const followsOn =
      next.ayah === prev.ayah + 1 || // the next ayah
      next.ayah <= prev.ayah; // going back: a new pass, or the next rakah starting over
    if (!followsOn) continue;
    out.push({ startSeconds: prev.endSeconds, endSeconds: next.startSeconds, where: "between" });
  }

  const lastEnd = Math.max(...sorted.map((a) => a.endSeconds));
  if (durationSeconds - lastEnd >= MIN_BREAK_SECONDS) {
    out.push({ startSeconds: lastEnd, endSeconds: durationSeconds, where: "ending" });
  }
  return out;
}

/**
 * The parts of a candidate that its own words account for.
 *
 * `words` are the measured words in and around it, each with the time it was
 * said; `sound` every stretch where the recording is as loud as recitation;
 * `fatihah` the recitations of Al-Fatihah found among the words. A word or a
 * sound inside one of those is the Fatihah's. **Everything else heard ends
 * the break**, whatever it is: it may be the surah, recited again or timed
 * late. So a break is a run between two such things (or the candidate's own
 * edges) holding only Fatihah and quiet, and the list can be empty, or
 * shorter than the candidate, or several pieces of it.
 *
 * It ends LAND_BEFORE_SECONDS ahead of whatever stops it — the word, or the
 * next ayah's start — except at the very end of the recording.
 *
 * **Quiet between two ayat must stand out** (`quietBar`, from
 * `quietBreakBar`): where the reciter's own pauses run long, a silence of
 * the same order is the recitation, not a break from it. Not asked of the
 * opening or the end, which are outside the recitation, nor of a gap that
 * holds an Al-Fatihah — there the quiet round it is the rakah's.
 */
export function confirmBreaks(
  candidate: BreakCandidate,
  words: Range[],
  sound: Range[],
  fatihah: Range[],
  quietBar = MIN_BREAK_SECONDS,
): ConfirmedBreak[] {
  const from = candidate.startSeconds;
  const to = candidate.endSeconds;
  const inFatihah = (w: Range) =>
    fatihah.some((f) => w.startSeconds >= f.startSeconds - 0.05 && w.endSeconds <= f.endSeconds + 0.05);
  // The Fatihah's own voice runs a little past the edges of its words — a
  // held last syllable — and that tail is the Fatihah's, not a stop.
  const outside = (s: Range): Range[] => {
    let left: Range[] = [s];
    for (const f of fatihah) {
      const a = f.startSeconds - FATIHAH_VOICE_MARGIN_SECONDS;
      const b = f.endSeconds + FATIHAH_VOICE_MARGIN_SECONDS;
      left = left.flatMap((p) => {
        if (b <= p.startSeconds || a >= p.endSeconds) return [p];
        return [
          { startSeconds: p.startSeconds, endSeconds: a },
          { startSeconds: b, endSeconds: p.endSeconds },
        ];
      });
    }
    return left.filter((p) => p.endSeconds - p.startSeconds >= MIN_SOUND_SECONDS);
  };
  const stops = [...words.filter((w) => !inFatihah(w)), ...sound.flatMap(outside)]
    .filter((w) => w.endSeconds > from && w.startSeconds < to)
    .sort((a, b) => a.startSeconds - b.startSeconds);

  const fatihahIn = (start: number, end: number) =>
    fatihah.reduce(
      (n, f) => n + Math.max(0, Math.min(end, f.endSeconds) - Math.max(start, f.startSeconds)),
      0,
    );
  const rakahGap = fatihahIn(from, to) >= FATIHAH_SHARE_SECONDS;

  const out: ConfirmedBreak[] = [];
  const keep = (start: number, end: number) => {
    if (end - start < MIN_BREAK_SECONDS) return;
    const holds = fatihahIn(start, end) >= FATIHAH_SHARE_SECONDS ? "fatihah" : "quiet";
    if (holds === "quiet" && end - start < MIN_QUIET_SECONDS) return;
    if (holds === "quiet" && candidate.where === "between" && !rakahGap && end - start < quietBar) return;
    out.push({ startSeconds: start, endSeconds: end, holds });
  };

  let cursor = from;
  for (const stop of stops) {
    keep(cursor, stop.startSeconds - LAND_BEFORE_SECONDS);
    cursor = Math.max(cursor, stop.endSeconds);
  }
  keep(cursor, candidate.where === "ending" ? to : to - LAND_BEFORE_SECONDS);
  return out;
}

/**
 * Where to jump to from `time`, or null to keep playing.
 *
 * `breaks` is the confirmed list as the server sends it, already in the
 * player's seconds and already clear of every ayah (lib/track-ayat.ts). The
 * ayat are asked anyway: nothing here jumps from inside one, whatever a
 * list says.
 */
export function gapSkipTarget(ayat: GapAyah[], breaks: Range[], time: number): number | null {
  for (const a of ayat) {
    if (time >= a.startSeconds && time < a.endSeconds) return null;
  }
  const inside = breaks.find((b) => time >= b.startSeconds && time < b.endSeconds);
  if (!inside) return null;
  return inside.endSeconds - time >= MIN_JUMP_SECONDS ? inside.endSeconds : null;
}

/**
 * A stored break as the player may use it: outside every ayah.
 *
 * The breaks were measured against the timings stored beside them, and a
 * start can be moved afterwards (`timings:snap`, `timings:confirm`) without
 * the breaks being measured again. So the list is never trusted over the
 * ayat: whatever of a break now lies under an ayah is taken off it, and what
 * is left is kept only if it is still a break's length.
 */
export function clearOfAyat<T extends Range>(breaks: T[], ayat: GapAyah[]): T[] {
  const out: T[] = [];
  for (const b of breaks) {
    let pieces: Range[] = [{ startSeconds: b.startSeconds, endSeconds: b.endSeconds }];
    for (const a of ayat) {
      pieces = pieces.flatMap((p) => {
        if (a.endSeconds <= p.startSeconds || a.startSeconds >= p.endSeconds) return [p];
        return [
          { startSeconds: p.startSeconds, endSeconds: a.startSeconds - LAND_BEFORE_SECONDS },
          { startSeconds: a.endSeconds, endSeconds: p.endSeconds },
        ];
      });
    }
    // A silence is held to MIN_QUIET_SECONDS here too, so a stored break
    // judged under an older, shorter line stops being skipped the moment the
    // line moves, without waiting for it to be measured again.
    const shortest = "holds" in b && b.holds === "quiet" ? MIN_QUIET_SECONDS : MIN_BREAK_SECONDS;
    for (const p of pieces) {
      if (p.endSeconds - p.startSeconds >= shortest) out.push({ ...b, ...p });
    }
  }
  return out;
}

/** A break's length as the app writes it: "59s" under a minute, "3:40" over. */
export function breakLength(seconds: number): string {
  const whole = Math.max(1, Math.round(seconds));
  if (whole < 60) return `${whole}s`;
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}
