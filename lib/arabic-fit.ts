/**
 * The Arabic size follow-along opens at: the largest at which every ayah of
 * the recitation can be read in place (Nov 30 2026, the owner's pick 2 of
 * mockups/follow-sizes/options.png, "fit the recitation").
 *
 * Measured over all 6,236 ayat in the view at iPhone 17 width (Amiri, 344px
 * line): at the old fixed 28px, 79 ayat in 22 surahs were too tall to read in
 * place and 8 taller than the screen (2:282 runs to 21 lines), while most
 * ayat are two lines and short surahs looked small. Fitting per recitation
 * opens Ar-Rahman and Ya-Sin at 36, Al-Kahf at 28, Al-Ahzab at 22.
 *
 * One size for the whole recitation, never per ayah: the view keeps every
 * ayah one size (a line that changes size rewraps and shoves its
 * neighbours), and a size that changed as you read would be the same jump.
 */

/** Sizes the fit may choose, largest first. Not above 36: at 41 most ayat
 * are three lines or more and a short surah stops reading as a list. */
export const FIT_SIZES = [36, 32, 28, 24, 22] as const;

/** When not even the smallest fits (Al-Baqarah 282 is a page at any size),
 * there is nothing to win by going small: the tall ayah is read down in time
 * with the reciter (TALL_* in follow-along), and the rest read better at 24. */
export const NO_FIT_SIZE = 24;

/** How many of the longest ayat (by letters) are measured. The longest by
 * letters is nearly always the tallest; a few more cover wrapping luck. */
export const FIT_SAMPLE = 6;

/**
 * The size to open at, given each candidate's tallest Arabic height and the
 * room an ayah may take. Pure, so it can be checked without a page.
 */
export function chooseFitSize(tallestAt: (size: number) => number, room: number): number {
  for (const size of FIT_SIZES) if (tallestAt(size) <= room) return size;
  return NO_FIT_SIZE;
}

/** The longest ayat of a recitation by letter count, at most FIT_SAMPLE. */
export function longestTexts(texts: string[]): string[] {
  return [...new Set(texts)].sort((a, b) => b.length - a.length).slice(0, FIT_SAMPLE);
}
