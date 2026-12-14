/**
 * A reciter's picture that can't be fetched becomes their initials.
 *
 * Until Dec 14 2026 a failed picture was a hole: the browser's broken-image
 * mark in a row, a blank disc on Search. A phone that can't reach a picture
 * (one tester's blocked the bucket outright, Dec 4 2026) showed a library of
 * them. `ReciterAvatar` already draws initials for a reciter with no photo;
 * this draws the same thing in the same `<img>`, so its size, shape and ring
 * are whatever the screen gave it.
 *
 * One listener for the whole document, as lib/press.ts is, so the avatar
 * stays a component the server can draw: an `error` doesn't bubble, hence
 * the capture. Pictures that failed before this was attached are found once
 * on the way in.
 *
 * **The `<img>` itself is never touched.** The first version set its `src`,
 * and a picture that failed before its part of the page had hydrated then
 * differed from what the server sent: React's mismatch warning, which in dev
 * is a dialog over the app (seven `test:targets` checks found it). Instead a
 * style rule keyed on the failed address draws the initials as the image's
 * `content`, in a stylesheet that is no part of the DOM. Every picture with
 * that address, drawn now or later, gets it.
 */

/** Set by `ReciterAvatar` on a photo: what to draw if it fails. */
export const INITIALS_ATTR = "data-initials";

function initialsPicture(initials: string, doc: Document): string {
  // A picture can't read the page's CSS variables, so they are read here.
  const css = getComputedStyle(doc.documentElement);
  const ground = css.getPropertyValue("--color-surface-2").trim() || "#161f2a";
  const ink = css.getPropertyValue("--color-accent").trim() || "#34d399";
  const text = initials.replace(/[<>&"']/g, "");
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">` +
    `<rect width="100" height="100" fill="${ground}"/>` +
    `<text x="50" y="50" text-anchor="middle" dominant-baseline="central" font-size="40" font-weight="600" letter-spacing="1" fill="${ink}" font-family="ui-sans-serif, system-ui, sans-serif">${text}</text>` +
    `</svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

/** Attaches the listener. Returns the function that takes it off again. */
export function attachPictureFallback(doc: Document): () => void {
  let sheet: CSSStyleSheet | null = null;
  const drawn = new Set<string>();
  const redraw = (img: HTMLImageElement) => {
    const initials = img.getAttribute(INITIALS_ATTR);
    const src = img.getAttribute("src");
    if (!initials || !src || drawn.has(src)) return;
    drawn.add(src);
    try {
      if (!sheet) {
        sheet = new CSSStyleSheet();
        doc.adoptedStyleSheets = [...doc.adoptedStyleSheets, sheet];
      }
      sheet.insertRule(`img[${INITIALS_ATTR}][src="${CSS.escape(src)}"] { content: url("${initialsPicture(initials, doc)}"); }`);
    } catch {
      // An older browser without constructed stylesheets keeps the hole.
    }
  };
  const failed = (e: Event) => {
    if (e.target instanceof HTMLImageElement) redraw(e.target);
  };
  doc.addEventListener("error", failed, true);
  for (const img of doc.querySelectorAll<HTMLImageElement>(`img[${INITIALS_ATTR}]`)) {
    if (img.complete && img.naturalWidth === 0) redraw(img);
  }
  return () => {
    doc.removeEventListener("error", failed, true);
    if (sheet) doc.adoptedStyleSheets = doc.adoptedStyleSheets.filter((s) => s !== sheet);
  };
}
