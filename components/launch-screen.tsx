"use client";

import { useEffect, useState } from "react";
import Mark from "@/components/mark";

/**
 * The mark on the app's background, from the first paint until the app is
 * ready — the way Spotify opens.
 *
 * iOS's own launch images (public/splash, scripts/build-splash.ts) are listed
 * too, but in the iOS Simulator a home-screen launch showed none of them:
 * black from iOS, then the page loading, then the app. This covers what the
 * page controls. It is in the server-rendered HTML, so it is the first thing
 * drawn — before scripts, data or the stylesheet's late arrival — and it
 * fades out once React has taken over, which is the moment the screen behind
 * it can be used.
 *
 * Home-screen only (`display-mode: standalone`, in globals.css): in a Safari
 * tab the browser's own chrome already says something is loading, and a logo
 * over every page load there would only be in the way. Rendered once, by the
 * root layout, so navigating inside the app never shows it again.
 */
export default function LaunchScreen() {
  const [ready, setReady] = useState(false);
  const [gone, setGone] = useState(false);

  useEffect(() => {
    // A frame later, so the app underneath has painted before the cover lifts.
    const raf = requestAnimationFrame(() => setReady(true));
    const timer = setTimeout(() => setGone(true), 600);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(timer);
    };
  }, []);

  if (gone) return null;

  return (
    <div
      aria-hidden
      className={`launch-screen fixed inset-0 z-[100] items-center justify-center transition-opacity duration-300 ${
        ready ? "pointer-events-none opacity-0" : "opacity-100"
      }`}
      style={{ background: "#09090b" }}
    >
      {/* 30% of the width, a touch above centre — the same placement as the
          iOS launch images, so if a phone does show those, the hand-over
          from one to the other doesn't move. */}
      <Mark className="w-[30vw] -translate-y-[4vh] text-accent" />
    </div>
  );
}
