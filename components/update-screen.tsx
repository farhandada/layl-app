"use client";

import { useEffect, useState } from "react";
import { askWhyNot, freeToLoad, loadNewBuild, sounding, type WhyNot } from "@/lib/build-check";

const ASK_EVERY_MS = 3000;
/** Past this it is not an update taking its minute, and saying so would be wrong. */
const GIVE_UP_MS = 180_000;

/**
 * Follows an update from a screen that couldn't open, and opens it when it
 * can: the new build is loaded by itself, unless a recitation is sounding or
 * paused part way, which a load would take with it. That waits for Reload.
 *
 * Returns null until the first answer, so the screen never says one thing and
 * then another.
 */
export function useUpdate(url?: string, onSame?: () => void): WhyNot | null {
  const [why, setWhy] = useState<WhyNot | null>(null);
  useEffect(() => {
    let gone = false;
    let wasDown = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const since = Date.now();
    const ask = async () => {
      const now = await askWhyNot();
      if (gone) return;
      if (now === "updated" && freeToLoad()) return void loadNewBuild(url);
      if (now === "same" && wasDown) {
        // Back on the same build (a plain restart).
        if (onSame && sounding()) return onSame();
        if (!sounding()) return void loadNewBuild(url);
      }
      if (now === "updating") wasDown = true;
      const waiting = wasDown && (now === "updating" || now === "unknown") && Date.now() - since < GIVE_UP_MS;
      // One lost question in the middle of an update doesn't change the words.
      setWhy(waiting ? "updating" : now === "updating" ? "unknown" : now);
      if (waiting) timer = setTimeout(ask, ASK_EVERY_MS);
    };
    void ask();
    return () => {
      gone = true;
      clearTimeout(timer);
    };
    // One watch per screen shown; `onSame` is new on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url]);
  return why;
}

/** "Layl is updating", or "Layl was updated" with Reload. */
export function UpdateWords({ why, url }: { why: "updating" | "updated"; url?: string }) {
  return (
    <div role="status" className="mx-auto flex min-h-[60dvh] max-w-md flex-col items-center justify-center gap-3 px-6 text-center">
      <h1 className="text-2xl font-bold tracking-tight">{why === "updating" ? "Layl is updating" : "Layl was updated"}</h1>
      {why === "updating" ? (
        <p className="text-sm text-muted">Back in about a minute.</p>
      ) : (
        <button
          type="button"
          onClick={() => void loadNewBuild(url)}
          className="mt-3 inline-flex min-h-12 items-center rounded-full bg-accent px-7 text-sm font-bold text-black"
        >
          Reload
        </button>
      )}
    </div>
  );
}
