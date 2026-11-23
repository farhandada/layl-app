/**
 * Makes one ayah and its meaning fit the space a Discover slide has for
 * them. Browser only.
 *
 * The size was picked from the text's length alone, and the meaning's
 * six-line limit was switched off by a `block` beside it, so a long ayah
 * with a long meaning (Al-Ahzab 35: six lines of Arabic over eleven of
 * English) was taller than its box. The box centres and clips, so it lost
 * the top of the first line and the bottom of the last — "this is cutting
 * off at the top" (the owner, with a screenshot, Nov 2026). Length can't
 * know: the same ayah fits on a tall phone and not on a short one. So it is
 * measured: shrink a little, then show the ayah without its meaning, then
 * shrink that, and only for the very longest start from the top, where at
 * least the opening is whole.
 */
const STEP = 0.05;
/** Smaller than this and the Arabic stops being readable at arm's length. */
const SMALLEST_WITH_MEANING = 0.75;
const SMALLEST_ALONE = 0.6;

export function fitAyah(el: HTMLElement | null): (() => void) | void {
  const box = el?.parentElement;
  if (!el || !box) return;
  // For `pnpm test:phone`, which can't import this module.
  (window as unknown as { __fitAyah?: typeof fitAyah }).__fitAyah = fitAyah;
  const meaning = el.querySelector<HTMLElement>("[data-meaning]");
  const run = () => {
    if (!el.isConnected || box.clientHeight === 0) return;
    el.style.removeProperty("zoom");
    box.style.removeProperty("justify-content");
    if (meaning) meaning.style.removeProperty("display");
    // A centred box can't be scrolled to what overflows its top, so only the
    // bottom half of an overflow shows here: any at all is too much.
    const over = () => box.scrollHeight > box.clientHeight + 1;
    const shrinkTo = (smallest: number) => {
      for (let z = 1 - STEP; over() && z >= smallest - 0.001; z -= STEP) el.style.setProperty("zoom", z.toFixed(2));
    };
    shrinkTo(SMALLEST_WITH_MEANING);
    if (over() && meaning) {
      meaning.style.display = "none";
      el.style.removeProperty("zoom");
      shrinkTo(SMALLEST_ALONE);
    }
    if (over()) box.style.justifyContent = "flex-start";
  };
  run();
  // Amiri arriving after the first paint changes every line's height.
  void document.fonts?.ready.then(run);
  // And the space itself can change after the fit. On the owner's iPhone the
  // feed's bottom moves up once it has measured the tab bar plus the home
  // indicator, and Al-Ahzab 35's meaning lost its last two lines (Nov 22
  // 2026); the test browser has no home indicator, so its box never moved.
  // Only a change of the box's own height runs it again: the box is sized by
  // the slide, not by what is in it, so a fit can't feed back into this.
  if (typeof ResizeObserver === "undefined") return;
  let height = box.clientHeight;
  const watch = new ResizeObserver(() => {
    if (box.clientHeight === height) return;
    height = box.clientHeight;
    run();
  });
  watch.observe(box);
  // A ref callback's cleanup (React 19): the slide is gone or redrawn.
  return () => watch.disconnect();
}
