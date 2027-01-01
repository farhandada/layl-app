"use client";

import { useEffect, useState } from "react";
import { useSayWhyNot } from "@/components/say-why-not";
import { UpdateWords, useUpdate } from "@/components/update-screen";
import { askWhyNot } from "@/lib/build-check";
import { DISCOVER_PATH } from "@/components/discover-host";

/** How long a tapped screen may take before asking whether an update holds it. */
const SLOW_MS = 2500;
/** And how long it may be empty, which no screen of Layl is. */
const EMPTY_MS = 600;
const LOOK_EVERY_MS = 200;

/** What the page holds: itself, the grey shapes of components/skeleton.tsx, or nothing. */
function pageShows(): "page" | "shapes" | "nothing" {
  const main = document.querySelector("main");
  if (main?.querySelector('[role="status"][aria-label="Loading"]')) return "shapes";
  return main?.firstElementChild ? "page" : "nothing";
}

type Tapped = { url: string; from: string };

/**
 * A tap on a screen while an update goes out, or just after.
 *
 * Caddy holds the request until the new build answers, so the tap is not
 * refused: it sat on the grey shapes, or on the old screen, for up to a
 * minute with nothing said. Then, the answer being another build's, Next
 * (16.4) empties a screen whose shapes were already up and never makes the
 * full load it means to (render-tree.js, exit 2): a blank page until the app
 * was closed. Both seen in WebKit, `pnpm test:page-errors update` and
 * `pnpm tsx scripts/test-update-swap.ts`.
 *
 * So a tap not answered in a moment, or answered with nothing, asks the
 * server, and only where that is an update does this cover the page (not the
 * tabs or the player) until the screen is there.
 */
export default function HeldScreen() {
  const [tapped, setTapped] = useState<Tapped | null>(null);

  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | undefined;
    let from = "";
    const drop = () => {
      clearInterval(timer);
      timer = undefined;
      setTapped(null);
    };
    const onClick = (e: MouseEvent) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const link = (e.target as Element | null)?.closest?.("a[href]");
      if (!(link instanceof HTMLAnchorElement) || link.target || link.origin !== location.origin) return;
      drop();
      // Discover is drawn by the layout, over a page that is empty by design.
      if (link.pathname === location.pathname || link.pathname === DISCOVER_PATH) return;
      const url = link.href;
      from = location.pathname;
      const since = Date.now();
      let emptySince = 0;
      let askedAt = 0;
      let shown = false;
      const mine = setInterval(() => {
        const now = Date.now();
        const shows = pageShows();
        emptySince = shows === "nothing" ? emptySince || now : 0;
        if (location.pathname !== from && shows === "page") return drop();
        // Past a minute nothing is held any more: the tap was dropped.
        if (!shown && now - since > 65_000) return drop();
        const due = now - since > SLOW_MS || (emptySince > 0 && now - emptySince > EMPTY_MS);
        if (shown || !due || now - askedAt < SLOW_MS) return;
        askedAt = now;
        void askWhyNot().then((why) => {
          if (mine !== timer || (why !== "updating" && why !== "updated")) return;
          shown = true;
          setTapped({ url, from });
        });
      }, LOOK_EVERY_MS);
      timer = mine;
    };
    document.addEventListener("click", onClick, true);
    // Going back leaves the tap behind too.
    window.addEventListener("popstate", drop);
    // A load held back under a recitation gives the old screen back and says
    // so in a toast (lib/hold-reload.ts): that tap is over.
    const onHeld = () => {
      if (location.pathname === from) drop();
    };
    window.addEventListener("pageshow", onHeld);
    return () => {
      clearInterval(timer);
      document.removeEventListener("click", onClick, true);
      window.removeEventListener("popstate", drop);
      window.removeEventListener("pageshow", onHeld);
    };
  }, []);

  return tapped ? <Held key={tapped.url} {...tapped} onOver={() => setTapped(null)} /> : null;
}

function Held({ url, from, onOver }: Tapped & { onOver: () => void }) {
  const why = useUpdate(url, onOver);
  const sayWhyNot = useSayWhyNot();
  // `updated` reaches here only where loading it would take a recitation
  // with it. With the old screen still up, that is given back and a toast
  // has the Reload; where the page was emptied, this has it.
  const over = why === "same" || why === "unknown";
  useEffect(() => {
    if (why === "updated" && location.pathname === from) void sayWhyNot(url).then(onOver);
    else if (over) onOver();
    // Said once, as it ends.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [why]);
  if (why === null || over) return null;
  return (
    <div data-held-screen className="fixed inset-0 z-[35] flex animate-[wait-show_200ms_ease-out] flex-col justify-center bg-bg pb-32">
      <UpdateWords why={why} url={url} />
    </div>
  );
}
