"use client";

/**
 * Installing Layl on Android, where Chrome can do it in one tap.
 *
 * Testers were iPhone only until Nov 27 2026, when the owner's parents turned
 * out to have Android phones. iOS has no install API, so first-open walks an
 * iPhone through Share → Add to Home Screen; Chrome on Android fires
 * `beforeinstallprompt` instead, and calling `prompt()` on the event from a
 * tap opens Chrome's own "Install app" dialog. The event fires once, shortly
 * after load, whether or not anything is listening, so it is caught here from
 * the layout (`InstallPromptCatcher`) and kept until first-open asks for it.
 * Where it never fires (another browser, already installed, Chrome deciding
 * not to) the step falls back to the ⋮ menu's own words.
 *
 * Two differences from iOS shape the step, both Chrome's documented
 * behaviour: an installed app on Android shares Chrome's cookies, so it opens
 * signed in and no code is shown; and push works in a plain Chrome tab, so
 * notifications don't wait on installing.
 */

type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };

let held: InstallEvent | null = null;
const listeners = new Set<() => void>();
let installed = false;

export function catchInstallPrompt(): () => void {
  const onPrompt = (e: Event) => {
    // Keep Chrome's own mini-bar from showing too: the step offers it.
    e.preventDefault();
    held = e as InstallEvent;
    listeners.forEach((l) => l());
  };
  const onInstalled = () => {
    installed = true;
    held = null;
    listeners.forEach((l) => l());
  };
  window.addEventListener("beforeinstallprompt", onPrompt);
  window.addEventListener("appinstalled", onInstalled);
  return () => {
    window.removeEventListener("beforeinstallprompt", onPrompt);
    window.removeEventListener("appinstalled", onInstalled);
  };
}

export function subscribeInstall(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

export const canPromptInstall = () => held !== null;
export const wasInstalled = () => installed;

/** Chrome's dialog, from a tap. True if the person chose Install. */
export async function promptInstall(): Promise<boolean> {
  const e = held;
  if (!e) return false;
  held = null; // an event can be prompted once
  listeners.forEach((l) => l());
  await e.prompt();
  const { outcome } = await e.userChoice;
  return outcome === "accepted";
}

export const isAndroid = () => typeof navigator !== "undefined" && /Android/i.test(navigator.userAgent);

export function isStandalone(): boolean {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}
