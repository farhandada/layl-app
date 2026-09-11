/**
 * Makes a control look pressed the instant it is touched.
 *
 * The app already had a press state, as a `:active` rule in globals.css, and
 * on a phone it arrived late. WebKit will not apply `:active` the moment a
 * finger lands, because it doesn't yet know whether the finger is pressing
 * the button or about to scroll the page under it — so it waits to see, and
 * only then paints. That wait is short and it is spent doing nothing, which
 * is exactly the interval a tap feels unanswered in.
 *
 * This takes the opposite bet: paint on `pointerdown`, which fires with no
 * delay at all, and take it back if the gesture turns out to be a scroll.
 * Being briefly wrong costs a highlight that clears itself before it can be
 * read; waiting to be right costs every tap in the app.
 *
 * One delegated listener rather than state in each of a hundred controls,
 * and touch only — a mouse keeps its hover and `:active` treatment, which is
 * already immediate there.
 *
 * Framework-free and kept apart from the component that mounts it so it can
 * be loaded into a bare page and driven by real pointer events — which is how
 * the sequencing below was checked, rather than by reasoning about it. There
 * is no `pnpm test:` script for it: that would put a browser in the way of a
 * suite that otherwise runs anywhere node does.
 */

/** Kept in step with the `:active` selectors in globals.css. */
export const PRESSABLE = 'button, a, [role="button"]';

/**
 * A tap can be over in three frames, which is quick enough that the highlight
 * would come and go without registering. Native controls hold it for a beat
 * for the same reason.
 */
export const MIN_VISIBLE_MS = 90;

/** Attaches the listeners. Returns the function that takes them off again. */
export function attachPressFeedback(doc: Document): () => void {
  let held: { el: HTMLElement; token: string; at: number } | null = null;
  let seq = 0;

  // The token guards against a stale release: press the same control twice in
  // quick succession and the first timer must not strip the second press's
  // highlight off it.
  const unpress = (el: HTMLElement, token: string) => {
    if (el.dataset.pressing === token) delete el.dataset.pressing;
  };

  const down = (e: Event) => {
    const pe = e as PointerEvent;
    if (pe.pointerType !== "touch" || !pe.isPrimary) return;

    const el = (pe.target as Element | null)?.closest<HTMLElement>(PRESSABLE);
    if (!el) return;
    // Nothing happens on a tap here, so nothing should look like it did.
    if (el.hasAttribute("disabled") || el.getAttribute("aria-disabled") === "true") {
      return;
    }

    const token = String(++seq);
    el.dataset.pressing = token;
    held = { el, token, at: Date.now() };
  };

  const up = () => {
    if (!held) return;
    const { el, token, at } = held;
    held = null;

    const shown = Date.now() - at;
    if (shown >= MIN_VISIBLE_MS) unpress(el, token);
    else setTimeout(() => unpress(el, token), MIN_VISIBLE_MS - shown);
  };

  // The gesture became a scroll, so the press was never a press. Off at once,
  // with none of the minimum above: a highlight that lingers into a scroll is
  // the thing this is avoiding.
  const cancel = () => {
    if (!held) return;
    const { el, token } = held;
    held = null;
    unpress(el, token);
  };

  const opts = { capture: true, passive: true };
  doc.addEventListener("pointerdown", down, opts);
  doc.addEventListener("pointerup", up, opts);
  doc.addEventListener("pointercancel", cancel, opts);
  // Belt and braces for the scroll case: `pointercancel` is the signal for it,
  // but a scroll starting is the thing being watched for and it costs one
  // early return per event to watch for it directly as well. Capture, because
  // scroll events on an inner scroller don't bubble.
  doc.addEventListener("scroll", cancel, opts);

  return () => {
    doc.removeEventListener("pointerdown", down, opts);
    doc.removeEventListener("pointerup", up, opts);
    doc.removeEventListener("pointercancel", cancel, opts);
    doc.removeEventListener("scroll", cancel, opts);
  };
}
