"use client";

import { useEffect } from "react";

/**
 * How much the visible area must shrink before it counts as the keyboard.
 * An iPhone keyboard takes 260px and up; the bars Safari slides in and out
 * take well under 120. Between the two there is nothing else.
 */
const KEYBOARD_MIN_PX = 150;

/**
 * Marks the document while the on-screen keyboard is actually up.
 *
 * `<html data-keyboard>` is what hides the bottom stack — see globals.css.
 * This replaced a CSS rule keyed on a text field having *focus*, which is not
 * the same thing and broke the first time it mattered: the search box takes
 * focus by itself when its screen opens, iOS does not raise a keyboard for
 * focus nobody tapped for, and so coming back to Search left the player bar
 * and the tab bar hidden with no keyboard anywhere — and no way to another
 * tab.
 *
 * So it measures instead of inferring. iOS leaves the layout viewport alone
 * when the keyboard rises and shrinks only the *visual* one, which is the
 * very behaviour that makes the fixed bars float, and is therefore also the
 * most direct sign that it has happened. The tallest visual viewport seen at
 * the current width is taken as "no keyboard"; the width is part of it so a
 * rotation starts a fresh baseline rather than reading as a keyboard.
 */
export default function KeyboardWatch() {
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    // Touch devices only. On a laptop the same measurement is somebody
    // dragging the window shorter, and the bars would vanish for it.
    if (!window.matchMedia("(hover: none)").matches) return;

    let width = vv.width;
    let tallest = vv.height;

    const update = () => {
      if (vv.width !== width) {
        width = vv.width;
        tallest = vv.height;
      }
      if (vv.height > tallest) tallest = vv.height;

      const up = tallest - vv.height > KEYBOARD_MIN_PX;
      document.documentElement.toggleAttribute("data-keyboard", up);
    };

    update();
    // Both: the visual viewport's own event is the one iOS fires for the
    // keyboard, and the window's covers the browsers that only fire that.
    vv.addEventListener("resize", update);
    window.addEventListener("resize", update);
    return () => {
      vv.removeEventListener("resize", update);
      window.removeEventListener("resize", update);
      document.documentElement.removeAttribute("data-keyboard");
    };
  }, []);

  return null;
}
