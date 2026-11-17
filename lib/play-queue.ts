import type { PlayerTrack } from "@/lib/types";

/**
 * One place in the player's queue. `queued` marks a recitation somebody put
 * there with "Add to queue", as opposed to one that arrived with the list a
 * play was started from — the split Spotify draws as "Next in queue" and
 * "Next from".
 *
 * Kept as a flag on the entries of the one queue array, not as a second list,
 * because everything else in the player — resume, the lock screen, Previous,
 * the persisted session — already works on `queue[index]`, and a second list
 * would mean teaching each of them where "current" lives now.
 *
 * The invariant every function here keeps: the queued entries still to play
 * sit together, directly after the one playing. That is what lets "Next in
 * queue" be a slice rather than a search, and what makes a new play, a
 * shuffle or a clear able to lift them out and put them back whole.
 */
export type QueueEntry = PlayerTrack & { queued?: boolean };

/** How many queued entries follow `index`. */
export function queuedCount(queue: QueueEntry[], index: number): number {
  let n = 0;
  while (queue[index + 1 + n]?.queued) n++;
  return n;
}

/** The queued entries still to play, in order. */
export function pendingQueued(queue: QueueEntry[], index: number): QueueEntry[] {
  return queue.slice(index + 1, index + 1 + queuedCount(queue, index));
}

/**
 * Adds a recitation to play after what's playing and after anything already
 * added — first in, first played, as Spotify does.
 */
export function addToQueue(queue: QueueEntry[], index: number, track: PlayerTrack): QueueEntry[] {
  const at = index + 1 + queuedCount(queue, index);
  return [...queue.slice(0, at), { ...track, queued: true }, ...queue.slice(at)];
}

/**
 * A list a play was just started from, with what was still waiting in the old
 * queue's "Next in queue" carried over to play straight after `at`. Starting
 * something new replaces where you are, not what you lined up.
 */
export function carryQueued(list: QueueEntry[], at: number, pending: QueueEntry[]): QueueEntry[] {
  if (pending.length === 0) return list;
  // The list may already hold a recitation that was queued — played from the
  // queue screen, say. It is carried once, as the queued copy.
  return [...list.slice(0, at + 1), ...pending, ...list.slice(at + 1)];
}

/** Everything queued taken out, so it can be put back where it belongs. */
export function withoutQueued(queue: QueueEntry[]): QueueEntry[] {
  return queue.filter((t) => !t.queued);
}

/** "Clear queue": drops what is waiting in Next in queue, nothing else. */
export function clearQueued(queue: QueueEntry[], index: number): QueueEntry[] {
  const n = queuedCount(queue, index);
  return [...queue.slice(0, index + 1), ...queue.slice(index + 1 + n)];
}

/**
 * Removes the entry at `position` — a place, not a track id, since the same
 * recitation can be in the queue twice — and says where `index` now points.
 */
export function removeAt(
  queue: QueueEntry[],
  index: number,
  position: number,
): { queue: QueueEntry[]; index: number } {
  if (position < 0 || position >= queue.length || position === index) return { queue, index };
  const next = queue.filter((_, i) => i !== position);
  return { queue: next, index: position < index ? index - 1 : index };
}

/**
 * Moves an upcoming entry from one place to another inside the section it is
 * in. A drag can't carry a recitation from Next in queue into Next from or
 * back: the boundary is what the invariant above rests on, and what the
 * screen draws as two headings.
 */
export function moveWithin(
  queue: QueueEntry[],
  index: number,
  from: number,
  to: number,
): QueueEntry[] {
  const n = queuedCount(queue, index);
  const inQueued = (p: number) => p > index && p <= index + n;
  const inRest = (p: number) => p > index + n && p < queue.length;
  const sameSection = (inQueued(from) && inQueued(to)) || (inRest(from) && inRest(to));
  if (from === to || !sameSection) return queue;
  const next = [...queue];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}

/**
 * Who the rest of the queue is from, when it is one reciter's — for "Next
 * from: Mishary Alafasi" and the player's "Playing from". Null for a mixed
 * list (search results, a playlist, the library shuffle), which is then not
 * named rather than named after whoever happens to be first.
 */
export function queueSource(queue: QueueEntry[]): { reciterId: string; reciterName: string } | null {
  const rest = withoutQueued(queue);
  if (rest.length < 2) return null;
  const first = rest[0];
  return rest.every((t) => t.reciterId === first.reciterId)
    ? { reciterId: first.reciterId, reciterName: first.reciterName }
    : null;
}
