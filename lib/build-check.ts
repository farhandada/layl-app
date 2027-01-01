/**
 * An app left open picks up a new build the next time no one would see it.
 *
 * Dec 7 2026: a friend's phone played the Discover bug fixed at 09:00 at
 * 12:41 — the page was still the morning's. Nothing told an open page about
 * a deploy except Next itself, and only on a screen fetched from the server
 * (`doMpaNavigation`, lib/hold-reload.ts); Discover fetches nothing but
 * /api/clips, and the tabs answer from the router's cache, so a phone that
 * stays in the app kept the old code for hours.
 *
 * So the app asks /api/build which build the server runs: on opening, and on
 * every return to the front, at most once a minute (a suspended iOS page
 * runs no timer). Anything but a clean answer — the 502 of a deploy's
 * minute, a redirect to sign-in — is "don't know", never "new".
 *
 * A new build is loaded only where no one sees it: hidden, nothing sounding,
 * and no recitation paused part way. A paused one keeps its lock-screen
 * tile, and a reload would take the tile with it; a press on it later would
 * do nothing. That waits for the recitation to end or the next hide without one.
 *
 * The reload must reach the network: the worker answers a page from its
 * copy first (public/sw.js), which is the old build's page. That copy is
 * dropped first. Once per server build per tab (sessionStorage), so a page
 * that still comes back old can't reload in a loop.
 */
import { noteAudio } from "@/lib/audio-session";

const OWN_BUILD = process.env.NEXT_PUBLIC_BUILD_ID ?? "dev";
const ASK_EVERY_MS = 60_000;
const RELOADED_FOR = "layl:reloaded-for-build";

/** A recitation sounding right now. */
export function sounding(): boolean {
  for (const el of document.querySelectorAll("audio")) {
    if (!el.paused && !el.ended && !el.dataset.priming) return true;
  }
  return false;
}

/** A recitation paused part way: the lock screen still offers it. */
function pausedPartWay(): boolean {
  for (const el of document.querySelectorAll("audio")) {
    if (el.dataset.priming) continue;
    if ((el.currentSrc || el.src) && el.paused && !el.ended && el.currentTime > 0) return true;
  }
  return false;
}

/** Whether to reload now. Pure, for the test. */
export function reloadNow(p: { stale: boolean; hidden: boolean; sounding: boolean; pausedPartWay: boolean; alreadyFor: boolean }): boolean {
  return p.stale && p.hidden && !p.sounding && !p.pausedPartWay && !p.alreadyFor;
}

/** What the server's answer says: a build other than ours, or nothing known. */
export function newerBuild(status: number, redirected: boolean, body: unknown, own: string): string | null {
  if (status !== 200 || redirected) return null;
  const build = (body as { build?: unknown } | null)?.build;
  if (typeof build !== "string" || !build || build === own) return null;
  return build;
}

/**
 * Why something didn't load, when an update could be the reason.
 *
 * Jan 1 2027, the owner: while an update goes out "it says couldn't load…
 * could we say something different". Reproduced on a production build: with
 * the old build's files gone, a tap on a screen not yet opened drew "Couldn't
 * load this", and its Try again could never work. During the restart itself
 * Caddy holds every request (one 502 in two weeks of its log), so a tap sat
 * on the grey shapes with nothing said. /api/build alone is not held
 * (deploy/Caddyfile), so a gateway error from it means the app is down now.
 *
 * - `updating`: the server isn't answering behind Caddy;
 * - `updated`: it runs another build than this page;
 * - `same`: it is up, on this page's own build;
 * - `unknown`: no signal, no answer in time, anything else. Never an update.
 */
export type WhyNot = "updating" | "updated" | "same" | "unknown";

/** What an answer from /api/build says. Pure, for the test. */
export function whyNot(status: number, redirected: boolean, body: unknown, own: string): WhyNot {
  if (redirected) return "unknown";
  if (status >= 502 && status <= 504) return "updating";
  if (newerBuild(status, redirected, body, own)) return "updated";
  return status === 200 && (body as { build?: unknown } | null)?.build === own ? "same" : "unknown";
}

const ANSWER_WITHIN_MS = 5000;
let askingWhy: Promise<WhyNot> | null = null;

/** Asks the server. One question at a time, however many things failed at once. */
export function askWhyNot(): Promise<WhyNot> {
  askingWhy ??= fetch("/api/build", { cache: "no-store", redirect: "manual", signal: AbortSignal.timeout(ANSWER_WITHIN_MS) })
    .then(async (res) => {
      const body: unknown = await res.json().catch(() => null);
      const why = whyNot(res.status, res.type === "opaqueredirect" || res.redirected, body, OWN_BUILD);
      if (why === "updated") markStale((body as { build: string }).build);
      return why;
    })
    .catch((): WhyNot => "unknown")
    .finally(() => {
      askingWhy = null;
    });
  return askingWhy;
}

/** Whether loading the new build now takes nothing from the listener, and hasn't just been tried. */
export function freeToLoad(): boolean {
  return !sounding() && !pausedPartWay() && !alreadyReloadedFor();
}

let leaving = false;

/** A full page load on purpose is coming: lib/hold-reload.ts lets it through. */
export function leave(): void {
  leaving = true;
}

export function isLeaving(): boolean {
  return leaving;
}

let stale = false;
let serverBuild: string | null = null;

/** The page is out of date (a newer build, or a load held back under a recitation). */
export function markStale(build?: string): void {
  stale = true;
  if (build) serverBuild = build;
}

function alreadyReloadedFor(): boolean {
  try {
    return sessionStorage.getItem(RELOADED_FOR) === (serverBuild ?? "held");
  } catch {
    return false;
  }
}

/** Loads the server's build, on this screen or at `url`. */
export async function loadNewBuild(url: string = window.location.href): Promise<void> {
  leave();
  try {
    sessionStorage.setItem(RELOADED_FOR, serverBuild ?? "held");
  } catch {
    // Private mode: no guard, but the worker's copy is gone, so the load is new.
  }
  noteAudio("reloading for a new build", serverBuild ?? "held");
  try {
    // The worker's copy of this page is the old build's; without it the
    // load goes to the network and comes back new.
    for (const key of await caches.keys()) await (await caches.open(key)).delete(url);
    void navigator.serviceWorker?.getRegistration().then((r) => r?.update()).catch(() => {});
  } catch {
    // No Cache API: the load still goes, Next's own check finishes the job.
  }
  // An address differing only by its #part would not load at all.
  if (new URL(url, window.location.href).href === window.location.href) window.location.reload();
  else window.location.assign(url);
}

/** Installs the check; returns its removal. */
export function watchForNewBuild(): () => void {
  let askedAt = 0;
  let asking = false;
  let gone = false;

  const consider = () => {
    if (gone) return;
    if (reloadNow({ stale, hidden: document.hidden, sounding: sounding(), pausedPartWay: pausedPartWay(), alreadyFor: alreadyReloadedFor() })) {
      gone = true;
      void loadNewBuild();
    }
  };

  const ask = () => {
    if (asking || Date.now() - askedAt < ASK_EVERY_MS) return;
    asking = true;
    askedAt = Date.now();
    fetch("/api/build", { cache: "no-store", redirect: "manual" })
      .then(async (res) => {
        const build = newerBuild(res.status, res.type === "opaqueredirect" || res.redirected, await res.json().catch(() => null), OWN_BUILD);
        if (build && !stale) {
          noteAudio("new build on the server", build);
          markStale(build);
        }
        consider();
      })
      .catch(() => {})
      .finally(() => {
        asking = false;
      });
  };

  const onVisibility = () => {
    if (!document.hidden) ask();
    consider();
  };
  // A recitation that stops while the app is hidden (it ended, the timer
  // stopped it) is the moment a hidden page becomes free to reload. A while
  // later, not at once: the queue starts the next recitation inside `ended`
  // (lib/play-queue.ts), after this capture listener has already run.
  let stopTimer = 0;
  const onAudioStop = () => {
    window.clearTimeout(stopTimer);
    stopTimer = window.setTimeout(consider, 2000);
  };

  ask();
  document.addEventListener("visibilitychange", onVisibility);
  document.addEventListener("pause", onAudioStop, true);
  document.addEventListener("ended", onAudioStop, true);
  window.addEventListener("online", ask);
  return () => {
    gone = true;
    window.clearTimeout(stopTimer);
    document.removeEventListener("visibilitychange", onVisibility);
    document.removeEventListener("pause", onAudioStop, true);
    document.removeEventListener("ended", onAudioStop, true);
    window.removeEventListener("online", ask);
  };
}
