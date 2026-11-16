"use client";

import { useEffect, useState } from "react";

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
      {/* The home-screen icon itself (public/icons/icon.svg) — the moon
          setting into three bands of water — not the one-colour in-app mark,
          so the tap goes from the icon to the same picture, larger. 30% of
          the width, a touch above centre, the same placement as the iOS
          launch images so a hand-over from one to the other doesn't move.
          Inline rather than an <img> of the file: an image is a second
          request, and this has to be there in the very first frame. */}
      <svg
        viewBox="0 0 100 100"
        className="w-[30vw] -translate-y-[4vh] overflow-hidden rounded-[22.5%]"
        aria-hidden
      >
        <rect width="100" height="100" fill="#09090b" />
        <circle cx="50" cy="48" r="22" fill="#10b981" />
        <rect y="58" width="100" height="42" fill="#0a4d38" />
        <rect y="70" width="100" height="30" fill="#0c6e50" />
        <rect y="82" width="100" height="18" fill="#0e9468" />
        {/* An edge, since the tile's own background is the screen's. */}
        <rect x="0.6" y="0.6" width="98.8" height="98.8" rx="22" fill="none" stroke="#3f3f46" strokeWidth="1.2" />
      </svg>
    </div>
  );
}
