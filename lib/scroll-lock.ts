/**
 * Holds the page still behind a sheet, on iOS too.
 *
 * `overflow: hidden` on the body was the lock until Nov 2026, and iOS
 * ignores it for the one case that matters: a field taking focus. Safari
 * scrolls the document to bring the field into view whatever the body's
 * overflow says, so opening Home's Reciter sheet (a field that focuses
 * itself) scrolled Home down to Recently added behind it — and with the
 * on-screen keyboard up, that stretch of page showed undimmed between the
 * sheet and the keyboard. Closing left Home scrolled. Seen in the Simulator
 * in the Nov 22 walk.
 *
 * Pinning the body with `position: fixed` at its own offset leaves nothing
 * for Safari to scroll; the offset is put back on release. Counted, so a
 * sheet opened from a sheet doesn't release the page under the first.
 */
let holders = 0;
let saved: { y: number; props: Record<string, string> } | null = null;

/**
 * Only these, and each put back as it was: the player sheet and the owner's
 * dialogs set `overflow` on the body themselves, and restoring the whole
 * style attribute could hand one of them back a stale value if they close in
 * a different order — a page that will not scroll.
 */
const PINNED = { position: "fixed", left: "0", right: "0", width: "100%" } as const;

export function lockScroll(): () => void {
  if (holders++ === 0) {
    const style = document.body.style;
    const y = window.scrollY;
    saved = {
      y,
      props: Object.fromEntries(["top", ...Object.keys(PINNED)].map((k) => [k, style.getPropertyValue(k)])),
    };
    for (const [k, v] of Object.entries(PINNED)) style.setProperty(k, v);
    style.setProperty("top", `-${y}px`);
  }
  let released = false;
  return () => {
    if (released) return;
    released = true;
    if (--holders > 0 || !saved) return;
    const { y, props } = saved;
    saved = null;
    const style = document.body.style;
    for (const [k, v] of Object.entries(props)) {
      if (v) style.setProperty(k, v);
      else style.removeProperty(k);
    }
    // Instant, whatever the page's scroll-behavior: this is putting the page
    // back where it was, not moving it.
    window.scrollTo({ top: y, behavior: "instant" });
  };
}
