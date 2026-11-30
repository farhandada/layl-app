"use client";

import { useState, useSyncExternalStore } from "react";

/**
 * A list shown to its first few rows, with "Show all N" for the rest: the
 * Account screen's On repeat, which ran ten rows deep and put everything
 * under it a long scroll away (the owner's pick, H, Nov 23 2026).
 *
 * The rows past `visible` stay in the page and are hidden by CSS
 * (globals.css, `[data-show-all]`), never split into a second list: a
 * TrackList's tap plays the rest of *its* list, so cutting it in two would
 * shorten what plays after a row.
 *
 * Arriving by Home's "See all" (`#<openOn>` on the address) it opens
 * already: that link promises the whole list. Read through
 * useSyncExternalStore so the server's answer (closed) and the phone's can
 * differ without a hydration error.
 */
export default function ShowAll({
  count,
  visible = 5,
  openOn,
  openOnPrefix,
  children,
}: {
  count: number;
  visible?: number;
  /** The section id whose hash opens it. */
  openOn?: string;
  /**
   * Opens for any hash starting with this: a reciter page's `#track-…`
   * (ScrollToHash) names a row that may be past the fold, and a link to a
   * hidden row would land on nothing.
   */
  openOnPrefix?: string;
  children: React.ReactNode;
}) {
  const [toggled, setToggled] = useState(false);
  const linked = useSyncExternalStore(
    subscribeHash,
    () =>
      (!!openOn && window.location.hash === `#${openOn}`) ||
      (!!openOnPrefix && window.location.hash.startsWith(`#${openOnPrefix}`)),
    () => false,
  );
  const open = toggled || linked || count <= visible;
  return (
    <>
      <div data-show-all={open ? undefined : visible}>{children}</div>
      {!open && (
        <button
          type="button"
          onClick={() => setToggled(true)}
          className="mt-3 h-11 rounded-full border border-text/25 px-5 text-sm font-semibold transition active:scale-95"
        >
          Show all {count}
        </button>
      )}
    </>
  );
}

function subscribeHash(onChange: () => void) {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
}
