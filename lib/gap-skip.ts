/**
 * Skip breaks: jump over the long stretches of a recording between two ayat
 * that no ayah accounts for — in a Taraweeh recording, the rukuh and sujood
 * between rakahs and the Al-Fatihah that opens the next one — using the
 * measured ayah timeline (Track.ayahTimings, through /ayat in edited time).
 * Asked for in Nov 2026 as "skip dhikr & silence", and called Skip gaps
 * until the owner found that name didn't say what it does.
 *
 * Pure, so the rules can be tested without audio (`pnpm test:gap-skip`).
 *
 * The rule this feature lives by is the library's own: skipping recitation
 * is far worse than playing some dhikr. **A gap in the timeline is only a
 * gap in the timeline** — it is also what a mis-timed ayah looks like, and
 * that is not a caution, it is what was found. On Nov 21 2026 every stretch
 * this file would have skipped in production was listed (76 recordings of
 * 1,151 with a timeline, 84 stretches), and 17 of them, plus the 5 in the
 * local library, were cut out of the audio and transcribed:
 *
 *  - Between ayah n and n+1, 10 to 27s (33 in production, 12 heard): every
 *    one was the surah. Maher Al Meaqli's Al-Hashr lost ayah 21 whole, his
 *    Hud ayah 16, Ahmad Al-Ajmy's An-Nisa ayah 56, each with the ayat either
 *    side in order and nothing to say a line was missing. All studio
 *    recordings, which have no breaks at all.
 *  - After the last ayah (17, 6 heard): three were silence, and two were
 *    recitation — the last ayah of Abu Bakr Al Shatri's Al-Mulk, and the
 *    last 150 seconds of Maher Al Meaqli's Al-Insan.
 *  - Before ayah 1 (34, 2 heard, none with a Basmala line): the reciter's
 *    isti'adha and Basmala.
 *  - The real ones, on the six-rakah Al-Baqarah: four of 51 to 60s, each a
 *    whole Al-Fatihah with the dhikr round it.
 *
 * It was on by default the whole time. So what is skipped now is only what
 * that evidence supports, and where it has no answer nothing is skipped:
 * between two ayat that follow on, from MIN_BREAK_SECONDS up; before a
 * Basmala line that was itself measured; never the end.
 *
 * What a length cannot do is say what a stretch holds. The loudness can't
 * either — the real breaks are an Al-Fatihah, as loud as the surah. Knowing
 * needs the stretch's own words checked against the surah's at alignment
 * time, and until that exists this rule is a bound, not a proof.
 */

export type GapAyah = { ayah: number; startSeconds: number; endSeconds: number };

/**
 * The shortest stretch between two ayat that is skipped.
 *
 * It was 10. Measured Nov 21 2026 (the table is in the file comment): the 33
 * such stretches in production ran 9.9 to 26.7s and all 12 transcribed were
 * recitation; the four real rakah breaks ran 50.7 to 59.7s. Thirty sits
 * between with room on both sides and takes every false one out. The one
 * real stretch it gives up is 16.1s on the Ash-Shu'ara recording — the tail
 * of an Al-Fatihah — which now plays.
 */
export const MIN_BREAK_SECONDS = 30;

/**
 * The shortest lead-in skipped before a recording's Basmala line. Shorter is
 * a breath and the isti'adha, which is how a recitation begins.
 */
export const MIN_LEAD_IN_SECONDS = 10;

/** Landing this far before the next ayah, so its first sound isn't clipped. */
export const LAND_BEFORE_SECONDS = 0.4;

/**
 * Not worth a jump: already nearly there. Also what keeps a seek that lands
 * a hair early from being skipped again.
 */
const MIN_JUMP_SECONDS = 2;

/** A stretch the player jumps over, in the same seconds the timeline is in. */
export type SkippedStretch = {
  /** Where the recitation before it stops (0 for a lead-in). */
  startSeconds: number;
  /** Where playback lands: just ahead of the next line. */
  endSeconds: number;
  /** A lead-in before the Basmala, or a break between two ayat. */
  where: "opening" | "between";
};

/**
 * Every stretch of this recording that would be skipped, in order.
 *
 * The one statement of the rule: `gapSkipTarget` reads its answer off this
 * list, and so does everything that tells a person what Skip breaks does
 * (the player's count, its list, the marks on its seek line). They can't
 * disagree about what a break is, because there is nowhere else it is
 * decided.
 */
export function skippedStretches(ayat: GapAyah[]): SkippedStretch[] {
  if (ayat.length === 0) return [];
  const sorted = [...ayat].sort((a, b) => a.startSeconds - b.startSeconds);
  const out: SkippedStretch[] = [];
  const land = (start: number) => Math.max(0, start - LAND_BEFORE_SECONDS);

  // Before the Basmala line (ayah 0), and only that. A timeline whose first
  // line is ayah 1 has the reciter's Basmala *inside* its lead-in — all 34
  // lead-ins in production were that — and one that begins later still has
  // lost its opening.
  const first = sorted[0];
  if (first.ayah === 0 && first.startSeconds >= MIN_LEAD_IN_SECONDS) {
    out.push({ startSeconds: 0, endSeconds: land(first.startSeconds), where: "opening" });
  }

  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1];
    const next = sorted[i];
    if (next.startSeconds - prev.endSeconds < MIN_BREAK_SECONDS) continue;
    // Ayat missing between them may be the stretch itself.
    const followsOn =
      next.ayah === prev.ayah + 1 || // the next ayah
      next.ayah <= prev.ayah; // going back: a new pass, or the next rakah starting over
    if (!followsOn) continue;
    out.push({ startSeconds: prev.endSeconds, endSeconds: land(next.startSeconds), where: "between" });
  }

  // Nothing after the last ayah. Trailing silence costs a few seconds before
  // the next recitation; the alternative cost Al-Mulk its last ayah.
  return out;
}

/** Where to jump to from `time`, or null to keep playing. */
export function gapSkipTarget(ayat: GapAyah[], time: number): number | null {
  // Inside any ayah: recitation, keep playing. Asked of every ayah and not
  // only the two either side, since a reciter going back can leave one pass
  // overlapping the stretch between two others.
  for (const a of ayat) {
    if (time >= a.startSeconds && time < a.endSeconds) return null;
  }
  const stretch = skippedStretches(ayat).find(
    (s) => time >= s.startSeconds && time < s.endSeconds,
  );
  if (!stretch) return null;
  return stretch.endSeconds - time >= MIN_JUMP_SECONDS ? stretch.endSeconds : null;
}

/** A break's length as the app writes it: "59s" under a minute, "3:40" over. */
export function breakLength(seconds: number): string {
  const whole = Math.max(1, Math.round(seconds));
  if (whole < 60) return `${whole}s`;
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}
