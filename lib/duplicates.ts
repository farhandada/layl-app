/**
 * Whether a recitation about to be added is one the library already has.
 *
 * Pure, so the rule can be tested without a database. "Already has" means the
 * same reciter reciting an overlapping stretch of the same surah — not the
 * same link, which the import refuses on its own. The same passage reaches a
 * phone three ways in a week: the full video, a clip of it, and a re-upload of
 * the clip.
 *
 * A blank range is the whole surah, and a whole surah is only a duplicate of
 * another whole surah. Counting it against every excerpt was tried and was
 * wrong the first time it was looked at: a reciter with all 114 surahs in the
 * library — ten of them here — then drew the warning for every clip of him
 * ever added, and a Taraweeh excerpt is not his studio recording of the surah.
 */
export type Passage = {
  ayahStart: number | null;
  ayahEnd: number | null;
};

export function overlaps(a: Passage, b: Passage): boolean {
  const lo = (p: Passage) => p.ayahStart ?? p.ayahEnd ?? 1;
  const hi = (p: Passage) => p.ayahEnd ?? p.ayahStart ?? Infinity;
  const whole = (p: Passage) => p.ayahStart === null && p.ayahEnd === null;
  if (whole(a) || whole(b)) return whole(a) && whole(b);
  return lo(a) <= hi(b) && lo(b) <= hi(a);
}
