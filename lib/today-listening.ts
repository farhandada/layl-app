/**
 * Today's listening as the server last said it, kept on the phone so the
 * streak line, its ring and your own row on a circle's board all count on
 * from the same figure (the owner, Dec 12 2026: a friend "knows he listened
 * more but it doesn't show").
 *
 * Every listening report (/api/plays) answers with the day's total after it,
 * so this is fed four times a minute while something plays without a read
 * of its own; the streak's stats read and a circle's board feed it too.
 * Within one date the total only grows, so the largest figure is the newest
 * and the order answers arrive in doesn't matter. What has played since the
 * last report is added on top by `useLiveToday` (components/use-live-today.ts).
 */
type Known = { date: string; seconds: number };

let known: Known | null = null;
const listeners = new Set<() => void>();

export function noteTodaySeconds(date: string | undefined, seconds: unknown): void {
  if (!date || typeof seconds !== "number" || !Number.isFinite(seconds)) return;
  if (known && known.date === date && known.seconds >= seconds) return;
  if (known && known.date > date) return;
  known = { date, seconds };
  for (const l of listeners) l();
}

/** The largest total the server has given for `date`, or 0. */
export function knownTodaySeconds(date: string): number {
  return known && known.date === date ? known.seconds : 0;
}

export function onTodaySeconds(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
