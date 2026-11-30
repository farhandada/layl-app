/**
 * What a listening report may be credited with, by the clock it arrived on.
 *
 * /api/plays capped each report at 30 seconds and took any number of them,
 * so a tester could loop it: 120 requests were an hour on a circle's board
 * (and the "passed you" push to everyone in it), and every `start` raised
 * the play count Popular and Discover rank by (Nov 29 2026 audit).
 *
 * Neither guard can cost real listening, because both are about time that
 * has actually passed. The player reports every 15s with the wall-clock time
 * since its last report, and Discover with the seconds it played; one stream
 * sounds at a time on a phone. So nobody's real listening outruns the clock,
 * and each account has a bucket that fills at one second per second, holds
 * one report's worth (MAX_REPORT_SECONDS) plus SLACK_SECONDS for rounding and
 * the second where a passage hands over to the player, and is spent by what
 * each report is credited. A burst empties it once and then gets only the
 * time that passes during it. (Slack granted per report instead was measured
 * giving a 120-report burst 387s; `pnpm test:listening-guard`.)
 *
 * In memory, in the one Next process the VM runs: a restart forgets it, which
 * gives back at most one bucket. Bounded so it can't grow without end.
 */

const SLACK_SECONDS = 3;
// The route's own per-report clamp (MAX_ELAPSED_SECONDS in app/api/plays).
const MAX_REPORT_SECONDS = 30;
const BUCKET_SECONDS = MAX_REPORT_SECONDS + SLACK_SECONDS;
// One counted play per person per recitation in this window. A recitation
// started again inside ten minutes is the same listen for "what everyone
// plays", which is all Track.playCount is used for.
const PLAY_WINDOW_MS = 10 * 60_000;
const MAX_ENTRIES = 5_000;

const buckets = new Map<string, { seconds: number; at: number }>();
const lastCountedPlay = new Map<string, number>();

function remember<T>(map: Map<string, T>, key: string, value: T) {
  map.delete(key);
  map.set(key, value);
  // Maps keep insertion order, so the first key is the longest untouched.
  if (map.size > MAX_ENTRIES) map.delete(map.keys().next().value!);
}

/**
 * Seconds of a report to credit to the day's listening: what it claims, but
 * no more than this account's bucket holds.
 */
export function creditableSeconds(
  accountId: string,
  claimed: number,
  now: number = Date.now(),
): number {
  const bucket = buckets.get(accountId);
  const held = bucket
    ? Math.min(BUCKET_SECONDS, bucket.seconds + Math.max(0, (now - bucket.at) / 1000))
    : BUCKET_SECONDS;
  const credited = Math.max(0, Math.min(claimed, held));
  remember(buckets, accountId, { seconds: held - credited, at: now });
  return credited;
}

/** Whether this `start` counts toward the recitation's shared play count. */
export function countsAsPlay(accountId: string, trackId: string, now: number = Date.now()): boolean {
  const key = `${accountId}:${trackId}`;
  const previous = lastCountedPlay.get(key);
  if (previous !== undefined && now - previous < PLAY_WINDOW_MS) return false;
  remember(lastCountedPlay, key, now);
  return true;
}

/**
 * For test scripts only: they send a scenario's reports in the same instant,
 * which is exactly what the bucket refuses, so each scenario starts full.
 */
export function resetListeningGuard() {
  buckets.clear();
  lastCountedPlay.clear();
}
