"use client";

import { useState } from "react";
import { setAutoScroll, useAutoScroll } from "@/lib/auto-scroll";
import { countUsage } from "@/lib/usage-client";

/**
 * "Auto scroll" and its switch, at the right of Discover's tab row (the
 * owner's pick 1, Dec 11 2026; lib/auto-scroll.ts says what it does).
 *
 * The control underneath is a real `<input type="checkbox" switch>`, drawn
 * over the whole row and invisible: iOS 18's Safari taps the phone's haptic
 * engine when its own switch is flipped, which nothing else on the web can
 * ask for, and it is a switch to VoiceOver. What shows is
 * drawn here (`.auto-switch` in app/globals.css): the thumb moves on a solved
 * spring, stretches under the finger as iOS's does, and the green runs along
 * behind it rather than fading in.
 *
 * No movement until a finger moves it: the server draws it off, and a phone
 * with it saved on must arrive showing on, not watch it slide there.
 */
export default function AutoScrollSwitch() {
  const on = useAutoScroll();
  const [moved, setMoved] = useState(false);
  return (
    <label
      data-auto-scroll
      data-on={on}
      data-moved={moved || undefined}
      className="auto-switch pointer-events-auto relative ml-auto flex min-h-12 cursor-pointer items-center gap-2 pr-1 pl-2 text-[15px] font-bold tracking-tight [-webkit-tap-highlight-color:transparent] [text-shadow:0_1px_8px_rgb(0_0_0/0.5)]"
    >
      <input
        type="checkbox"
        // React doesn't know `switch` yet; Safari 17.4+ does.
        {...{ switch: "" }}
        // Said outright: not every engine maps the attribute to the role yet.
        role="switch"
        checked={on}
        onChange={(e) => {
          setMoved(true);
          setAutoScroll(e.target.checked);
          countUsage(e.target.checked ? "discover:auto-on" : "discover:auto-off");
        }}
        className="absolute inset-0 z-10 m-0 size-full cursor-pointer opacity-0"
      />
      <span className="auto-switch-label">Auto scroll</span>
      <span aria-hidden className="auto-switch-track">
        <span className="auto-switch-fill" />
        <span className="auto-switch-thumb" />
      </span>
    </label>
  );
}
