"use client";

import { useEffect } from "react";

/**
 * How much the visible area must shrink before it counts as the keyboard.
 * An iPhone keyboard takes 260px and up; the bars Safari slides in and out
 * take well under 120. Between the two there is nothing else.
 */
const KEYBOARD_MIN_PX = 150;

/** Where the last keyboard's height is kept between visits. */
const KEYBOARD_HEIGHT_KEY = "layl:keyboard-height";

/**
 * The keyboard's share of the screen before one has ever been measured: 369
 * of 874pt on an iPhone 17 with the bar above the keys. Short of the truth
 * the field still clears the keyboard (it sits 100pt and more above the
 * sheet's foot); over it the sheet settles down a little once measured.
 */
const KEYBOARD_GUESS = 0.42;

/** How long a mounting sheet has to read `data-keyboard-coming`. */
const SHEET_READS_MS = 100;

/** A field focused this soon after a finger came down on it was tapped. */
const TAP_FOCUS_MS = 1000;

/** How long an expected keyboard is waited for, and a leaving one. */
const KEYBOARD_WAIT_MS = 1000;

const NO_KEYBOARD_TYPES = new Set([
  "button", "checkbox", "color", "file", "hidden", "image", "radio", "range", "reset", "submit",
]);

/** Whether focus here raises the on-screen keyboard. */
function takesKeyboard(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target instanceof HTMLInputElement) {
    return !NO_KEYBOARD_TYPES.has(target.type) && !target.readOnly && target.inputMode !== "none";
  }
  return target instanceof HTMLTextAreaElement || target.isContentEditable;
}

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

    // The keyboard is told to a page late. On the owner's iPhone (screen
    // recording, Nov 30 2026, "Start or join a circle") the sheet's field took
    // focus where the keyboard was about to stand, iOS pushed the whole page
    // up some 250pt to show it, and only then did the measurement below lift
    // the sheet the rest of the way: three movements for one tap. Closing, the
    // keyboard went and the sheet hung where it had stood for half a second
    // before the resize arrived and dropped it.
    //
    // So neither end waits for the measurement. A field taking focus lifts
    // the sheets by the height the keyboard had last time, before iOS looks
    // at where the field is, so it finds nothing to reveal; a field letting
    // go of focus lowers them at once, alongside the keyboard. The
    // measurement still has the last word once it comes.
    let remembered = 0;
    try {
      remembered = Number(window.localStorage.getItem(KEYBOARD_HEIGHT_KEY)) || 0;
    } catch {
      // Private mode: the guess below serves.
    }
    let measured = 0;
    let coming = 0;
    let leaving = false;
    let comingTimer = 0;
    let leavingTimer = 0;
    let nearTimer = 0;

    const apply = () => {
      const root = document.documentElement;
      const inset = leaving ? 0 : Math.max(measured, coming);
      // The lift ahead of the keyboard is a place to arrive at, not a move:
      // eased, a sheet opening for the second time was still 130pt short of
      // it when the keyboard came up (Simulator; bottom-sheet.tsx eases its
      // padding by this). Everything after that is a move and is eased.
      // Leaving is the longest of them: the sheet goes down with the
      // keyboard at the keyboard's pace, not ahead of it.
      root.style.setProperty("--keyboard-inset-ms", coming > 0 && !leaving ? "0ms" : leaving ? "380ms" : "200ms");
      root.style.setProperty("--keyboard-inset", `${Math.round(inset)}px`);
    };

    const update = () => {
      if (vv.width !== width) {
        width = vv.width;
        tallest = vv.height;
      }
      if (vv.height > tallest) tallest = vv.height;

      const up = tallest - vv.height > KEYBOARD_MIN_PX;
      const root = document.documentElement;
      root.toggleAttribute("data-keyboard", up);
      // How much of the bottom of the screen the keyboard is standing on,
      // for anything pinned there that has to stay in sight: a sheet with a
      // field in it (components/bottom-sheet.tsx). iOS neither moves nor
      // resizes a fixed element for the keyboard, so the "New playlist" sheet
      // opened, raised the keyboard and sat entirely behind it — name box,
      // Create and Cancel (seen in the Simulator, Nov 2026; Playwright has no
      // keyboard and showed nothing wrong). Measured against the layout's own
      // height, which is what a fixed element is pinned to, less wherever the
      // visible part has been panned to.
      //
      // `innerHeight`, not the root's `clientHeight`: in the Home Screen app
      // the root reads 812 of the screen's 874 on some launches, before any
      // sheet is open, while the fixed layers still end at 874 (measured in
      // the Simulator, Nov 30 2026: backdrop bottom 874, innerHeight 874,
      // clientHeight 812). The sheet then stood 62pt into the keyboard, its
      // last button under the bar above the keys.
      measured = up ? Math.max(0, window.innerHeight - vv.height - vv.offsetTop) : 0;
      if (up) {
        const height = Math.round(tallest - vv.height);
        if (height !== remembered) {
          remembered = height;
          try {
            window.localStorage.setItem(KEYBOARD_HEIGHT_KEY, String(height));
          } catch {
            // Remembered for this visit only.
          }
        }
        // It is here: what was expected gives way to what is.
        coming = 0;
        window.clearTimeout(comingTimer);
      } else {
        leaving = false;
        window.clearTimeout(leavingTimer);
      }
      apply();
    };

    const onFocusIn = (e: FocusEvent) => {
      if (!takesKeyboard(e.target)) return;
      const root = document.documentElement;
      leaving = false;
      window.clearTimeout(leavingTimer);
      if (measured > 0) return;
      // Only for a field that took focus by itself, as a sheet opening with
      // one does. A field somebody tapped is iOS's to show: where it lies
      // behind the keyboard iOS shrinks the page to what is left above the
      // keys and scrolls it there (Simulator: innerHeight 874 to 505,
      // scrollY 369), the fixed layers come up with it, and a lift on top of
      // that threw the sheet to the top of the screen for a moment.
      if (e.target === tapped && performance.now() - tappedAt < TAP_FOCUS_MS) return;
      coming = remembered || Math.round(tallest * KEYBOARD_GUESS);
      apply();
      // Says so to a sheet opening with this field (bottom-sheet.tsx), which
      // rises with the keyboard instead of by `sheet-rise`. Held a moment:
      // the sheet reads it as it mounts, in this same script.
      root.setAttribute("data-keyboard-coming", "");
      window.clearTimeout(nearTimer);
      nearTimer = window.setTimeout(() => root.removeAttribute("data-keyboard-coming"), SHEET_READS_MS);
      // Focus is not a keyboard (see above): with a hardware one attached, or
      // focus nobody tapped for, none rises, and a sheet must not be left
      // standing on a keyboard that never came.
      window.clearTimeout(comingTimer);
      comingTimer = window.setTimeout(() => {
        coming = 0;
        apply();
      }, KEYBOARD_WAIT_MS);
    };

    let tapped: EventTarget | null = null;
    let tappedAt = 0;
    const onPointerDown = (e: PointerEvent) => {
      tapped = e.target;
      tappedAt = performance.now();
    };

    const onFocusOut = () => {
      // After the event: focus moving from one field to another passes
      // through here, and the keyboard stays for that.
      window.setTimeout(() => {
        if (takesKeyboard(document.activeElement)) return;
        coming = 0;
        window.clearTimeout(comingTimer);
        if (measured > 0) {
          leaving = true;
          // iOS pans the visible part on the keyboard's way down, and each
          // pan is measured: without `leaving` one of those put the sheet
          // back up for a frame. Let go of in case no resize ever says so.
          window.clearTimeout(leavingTimer);
          leavingTimer = window.setTimeout(() => {
            leaving = false;
            update();
          }, KEYBOARD_WAIT_MS);
        }
        apply();
      }, 0);
    };

    update();
    // Both: the visual viewport's own event is the one iOS fires for the
    // keyboard, and the window's covers the browsers that only fire that.
    vv.addEventListener("resize", update);
    // And its scroll: iOS pans the visible part under the keyboard without
    // resizing it, which moves where the bottom of the screen is.
    vv.addEventListener("scroll", update);
    window.addEventListener("resize", update);
    // Capture, so it runs inside the very `focus()` call: React focuses an
    // `autoFocus` field as it mounts the sheet, and the lift has to be in
    // place before that returns.
    document.addEventListener("focusin", onFocusIn, true);
    document.addEventListener("focusout", onFocusOut, true);
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("focusin", onFocusIn, true);
      document.removeEventListener("focusout", onFocusOut, true);
      window.clearTimeout(comingTimer);
      window.clearTimeout(leavingTimer);
      window.clearTimeout(nearTimer);
      document.documentElement.removeAttribute("data-keyboard-coming");
      vv.removeEventListener("resize", update);
      vv.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
      document.documentElement.removeAttribute("data-keyboard");
      document.documentElement.style.removeProperty("--keyboard-inset");
      document.documentElement.style.removeProperty("--keyboard-inset-ms");
    };
  }, []);

  return null;
}
