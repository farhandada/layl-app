/**
 * Scroll animations are driven by JavaScript, so the blanket reduced-motion
 * rule in `globals.css` can't reach them — it only flattens CSS transitions and
 * animations. Anything calling `scrollTo`/`scrollIntoView` has to ask the media
 * query itself, which is what this is for.
 */
export function scrollBehavior(): ScrollBehavior {
  if (typeof window === "undefined") return "auto";

  return window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ? "auto"
    : "smooth";
}
