/**
 * The moment a day's listening crosses the streak threshold, announced from
 * the play reporter to whoever wants to react to it.
 *
 * A window event rather than React state for two reasons. PlayerProvider —
 * the only thing that talks to /api/plays — wraps ToastProvider in
 * app/(app)/layout.tsx, so it cannot call useToast() itself. And this is a
 * one-shot announcement, not a value: as state it would need clearing after
 * every read, and two listeners (the toast and the header figure) would have
 * to coordinate over who clears it.
 *
 * The server decides when this fires, exactly once per day — see the crossing
 * check in app/api/plays/route.ts.
 */

const EVENT = "recitations:streak-earned";

export type StreakEarned = {
  /** Days in the streak, including the one just earned. */
  streakDays: number;
  /** Yesterday was won back by this: the streak's own moment (components/streak-restore.tsx). */
  wonBack?: boolean;
};

export function emitStreakEarned(detail: StreakEarned): void {
  window.dispatchEvent(new CustomEvent<StreakEarned>(EVENT, { detail }));
}

const FAVORITE_EVENT = "layl:favorite-changed";

/**
 * A heart was set or cleared somewhere, so every other heart for the same
 * recitation on screen follows. The player's heart and a list's heart kept
 * their own state, so one could say favourited while the other didn't.
 */
export function emitFavoriteChanged(trackId: string, favorite: boolean): void {
  window.dispatchEvent(new CustomEvent(FAVORITE_EVENT, { detail: { trackId, favorite } }));
}

export function onFavoriteChanged(
  handler: (detail: { trackId: string; favorite: boolean }) => void,
): () => void {
  const listener = (e: Event) =>
    handler((e as CustomEvent<{ trackId: string; favorite: boolean }>).detail);
  window.addEventListener(FAVORITE_EVENT, listener);
  return () => window.removeEventListener(FAVORITE_EVENT, listener);
}

const GOAL_EVENT = "layl:goal-changed";

/** The daily goal changed, so anything drawing today's progress re-reads it. */
export function emitGoalChanged(): void {
  window.dispatchEvent(new Event(GOAL_EVENT));
}

export function onGoalChanged(handler: () => void): () => void {
  window.addEventListener(GOAL_EVENT, handler);
  return () => window.removeEventListener(GOAL_EVENT, handler);
}

/** Returns an unsubscribe function, shaped for an effect cleanup. */
export function onStreakEarned(handler: (detail: StreakEarned) => void): () => void {
  const listener = (e: Event) => handler((e as CustomEvent<StreakEarned>).detail);
  window.addEventListener(EVENT, listener);
  return () => window.removeEventListener(EVENT, listener);
}

const PLAY_ERROR_EVENT = "layl:play-error";

/**
 * A recitation couldn't be played. `skipped`: the player moved on to the
 * next; `offline`: no signal, so it stayed put; `stopped`: several failed in
 * a row, so it stopped rather than run through the queue.
 */
export type PlayErrorKind = "skipped" | "offline" | "stopped";

export function emitPlayError(trackId: string | null, kind: PlayErrorKind = "skipped"): void {
  window.dispatchEvent(new CustomEvent(PLAY_ERROR_EVENT, { detail: { trackId, kind } }));
}

export function onPlayError(handler: (kind: PlayErrorKind) => void): () => void {
  const listener = (e: Event) =>
    handler((e as CustomEvent<{ kind?: PlayErrorKind }>).detail?.kind ?? "skipped");
  window.addEventListener(PLAY_ERROR_EVENT, listener);
  return () => window.removeEventListener(PLAY_ERROR_EVENT, listener);
}

const LIBRARY_EVENT = "layl:library-changed";

/**
 * A recitation was deleted, split or re-labelled. router.refresh() redraws
 * server-rendered screens, but Search holds its results in client state, so a
 * deleted result stayed on screen and played a dead address when tapped.
 */
export function emitLibraryChanged(): void {
  window.dispatchEvent(new Event(LIBRARY_EVENT));
}

export function onLibraryChanged(handler: () => void): () => void {
  window.addEventListener(LIBRARY_EVENT, handler);
  return () => window.removeEventListener(LIBRARY_EVENT, handler);
}
