/**
 * The queue's "Add to queue" rules (lib/play-queue.ts), without a browser.
 *
 * Each case is written as the queue reads on the screen — `A*` is the one
 * playing, a lower-case letter is a recitation someone added — so a failure
 * prints the order that went wrong rather than a diff of objects.
 */
import {
  addToQueue,
  carryQueued,
  clearQueued,
  moveWithin,
  pendingQueued,
  queueSource,
  removeAt,
  jumpTo,
  removeTrack,
  settle,
  withoutAdded,
  type QueueEntry,
} from "../lib/play-queue";
import type { PlayerTrack } from "../lib/types";

const t = (id: string, reciterId = "r1"): PlayerTrack =>
  ({ id, title: id, reciterId, reciterName: reciterId }) as unknown as PlayerTrack;

/** A queue from letters; a lower-case one is queued. */
const q = (s: string): QueueEntry[] =>
  [...s].map((c) => ({ ...t(c.toUpperCase()), queued: c === c.toLowerCase() || undefined }));
const show = (queue: QueueEntry[], index: number) =>
  queue.map((e, i) => (e.queued ? e.id.toLowerCase() : e.id) + (i === index ? "*" : "")).join(" ");

let fail = 0;
const check = (label: string, got: string, want: string) => {
  const ok = got === want;
  if (!ok) fail++;
  console.log(`${ok ? "ok  " : "FAIL"}  ${label.padEnd(52)} ${got}${ok ? "" : `   want: ${want}`}`);
};

// ---- adding
check("first add goes straight after what's playing", show(addToQueue(q("ABC"), 0, t("X")), 0), "A* x B C");
check("a second add goes after the first, not before", show(addToQueue(q("AxBC"), 0, t("Y")), 0), "A* x y B C");
check("adding mid-queue lands after the current one", show(addToQueue(q("ABCD"), 2, t("X")), 2), "A B C* x D");
check("adding at the very end", show(addToQueue(q("AB"), 1, t("X")), 1), "A B* x");

// ---- a new play keeps what was queued
{
  const old = q("AxyBC");
  const pending = pendingQueued(old, 0);
  const fresh = q("PQR");
  check("starting a new list keeps the adds next", show(carryQueued(fresh, 1, pending), 1), "P Q* x y R");
  check("nothing queued leaves the list alone", show(carryQueued(fresh, 0, []), 0), "P* Q R");
}
check("only adds still to come are pending, not played ones", pendingQueued(q("xAyB"), 1).map((e) => e.id).join(""), "Y");

// ---- clear
check("clear drops Next in queue only", show(clearQueued(q("AxyBC"), 0), 0), "A* B C");
check("clear leaves already-played adds alone", show(clearQueued(q("xAyB"), 1), 1), "X A* B".replace("X", "x"));
check("clear with nothing queued changes nothing", show(clearQueued(q("ABC"), 0), 0), "A* B C");

// ---- remove by place
{
  const r = removeAt(q("ABCD"), 2, 3);
  check("removing after the current keeps the index", show(r.queue, r.index), "A B C*");
  const r2 = removeAt(q("ABCD"), 2, 0);
  check("removing before the current shifts the index", show(r2.queue, r2.index), "B C*D".replace("*D", "* D"));
  const r3 = removeAt(q("ABC"), 1, 1);
  check("the one playing can't be removed", show(r3.queue, r3.index), "A B* C");
  // Same recitation twice: removing one place must not take both.
  const dup: QueueEntry[] = [t("A"), t("B"), t("B")];
  const r4 = removeAt(dup, 0, 2);
  check("a duplicate is removed by place, not by id", show(r4.queue, r4.index), "A* B");
}

// ---- reordering stays inside its section
check("drag within Next in queue", show(moveWithin(q("AxyzB"), 0, 3, 1), 0), "A* z x y B");
check("drag within Next from", show(moveWithin(q("AxBCD"), 0, 4, 2), 0), "A* x D B C");
check("can't drag an add into Next from", show(moveWithin(q("AxyB"), 0, 1, 3), 0), "A* x y B");
check("can't drag Next from into the adds", show(moveWithin(q("AxyB"), 0, 3, 1), 0), "A* x y B");
check("can't drag the one playing", show(moveWithin(q("ABC"), 0, 0, 2), 0), "A* B C");
check("can't drag something already played", show(moveWithin(q("ABCD"), 2, 0, 3), 2), "A B C* D");

// ---- naming the source
{
  const one = [t("A", "maher"), t("B", "maher"), { ...t("X", "other"), queued: true }];
  check("one reciter's list is named, adds ignored", queueSource(one)?.reciterName ?? "null", "maher");
  check("a mixed list is not named", queueSource([t("A", "a"), t("B", "b")])?.reciterName ?? "null", "null");
  check("a single recitation is not a source", queueSource([t("A", "a")])?.reciterName ?? "null", "null");
}

// ---- jumping keeps what was added
{
  const r = jumpTo(q("AxyBCD"), 0, 4);
  check("tap a Next-from row: adds follow it", show(r.queue, r.index), "A B C* x y D");
  const r2 = jumpTo(q("AxyzB"), 0, 3);
  check("tap the 3rd add: the other two follow it", show(r2.queue, r2.index), "A Z* x y B");
  const r3 = jumpTo(q("AxB"), 0, 1);
  check("tap the 1st add: it plays, flag cleared", show(r3.queue, r3.index), "A X* B");
  const r4 = jumpTo(q("ABC"), 2, 0);
  check("jumping back is a plain move", show(r4.queue, r4.index), "A* B C");
  // Previous with adds waiting (review, Nov 2026): they stay next.
  const r5 = jumpTo(q("ABxyC"), 1, 0);
  check("previous keeps adds next", show(r5.queue, r5.index), "A* x y B C");
  const r6 = jumpTo(q("ABCxD"), 2, 0);
  check("tap a played row keeps adds next", show(r6.queue, r6.index), "A* x B C D");
}
check("settle clears the flag on what plays", show(settle(q("Ax"), 1), 1), "A X*");
{
  // Repeat all goes round without what was added — even after it played,
  // when settle has cleared `queued` (found by review, Nov 2026: the add
  // repeated forever).
  let queue = addToQueue(q("AB"), 0, t("Q"));
  queue = settle(queue, 1);
  check("an add that played is still left out of the next lap", withoutAdded(queue).map((e) => e.id).join(""), "AB");
}

// ---- removing every copy keeps the index on the same entry
{
  const dup: QueueEntry[] = [t("B"), t("A"), t("B"), t("C"), t("D")];
  const r = removeTrack(dup, 3, "B");
  check("two copies before the current: index moves back two", show(r.queue, r.index), "A C* D");
  const r2 = removeTrack(q("ABC"), 1, "B");
  check("removing the one playing: next one plays", show(r2.queue, r2.index), "A C*");
  const r3 = removeTrack(q("AB"), 1, "B");
  check("removing the last, playing: index stays in range", show(r3.queue, r3.index), "A*");
}

console.log(fail ? `\n${fail} failed` : "\nall passed");
process.exit(fail ? 1 : 0);
