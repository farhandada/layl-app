/**
 * What of a taken juz has been heard, worked out on the phone.
 *
 * The player says where it is (`juzTick`, from timeupdate, which keeps
 * firing with the phone locked) and when it stops or jumps (`juzRest`).
 * Those make stretches of audio actually played; an ayah counts once it lies
 * wholly inside them. A seek to the end is a jump, so what it passed over
 * never counts, and the juz only ticks itself when every ayah has.
 *
 * Only for a recitation in a juz the listener has taken and not finished:
 * the server says so in its answer to the play's "start" (app/api/plays),
 * and for everyone else nothing is fetched, sent or kept.
 */
import { MEASURED_METHODS, type TimingMethod } from "@/lib/ayah-timeline";
import { juzParts, type Range } from "@/lib/juz";

export type Span = [from: number, to: number];
type Timed = { ayah: number; startSeconds: number; endSeconds: number };

/** Heard fired by a finished juz; components/juz-note.tsx says so. */
export const JUZ_DONE_EVENT = "layl:juz-done";

/** How far ahead of the clock timeupdate may run: iOS throttles it to about a second. */
const SLACK_SECONDS = 1;
/** A hole this small is a pause and play, or a late event, not a skip. */
const HOLE_SECONDS = 1.25;
const SEND_EVERY_MS = 12_000;
/** A stretch shorter than this can't be holding an ayah nobody timed: an edit cut it away. */
const UNTIMED_AYAH_SECONDS = 1;
const KEPT_TRACKS = 6;
const STORE_KEY = "layl:juz-spans";

export function addSpan(spans: Span[], [from, to]: Span): Span[] {
  const out: Span[] = [];
  for (const [a, b] of [...spans, [from, to] as Span].sort((x, y) => x[0] - y[0])) {
    const last = out[out.length - 1];
    if (last && a <= last[1] + HOLE_SECONDS) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

function covered(spans: Span[], from: number, to: number): boolean {
  const length = to - from;
  const heard = spans.reduce((n, [a, b]) => n + Math.max(0, Math.min(b, to) - Math.max(a, from)), 0);
  return length - heard <= Math.min(1, length * 0.2);
}

/**
 * The ayat heard whole. Of an ayah said more than once the longest saying
 * must be heard: a reciter going back may say only part of it. One the
 * timeline has no time for counts when everything from the ayah before it to
 * the one after was heard, or a juz holding it could never finish.
 */
export function ayatHeard(spans: Span[], timed: Timed[], last: number): Range[] {
  const longest = new Map<number, Timed>();
  for (const t of timed) {
    const held = longest.get(t.ayah);
    if (!held || t.endSeconds - t.startSeconds > held.endSeconds - held.startSeconds) longest.set(t.ayah, t);
  }
  const out: Range[] = [];
  let before: Timed | null = null;
  for (let ayah = 1; ayah <= last; ayah++) {
    const own = longest.get(ayah);
    let heard: boolean;
    if (own) heard = covered(spans, own.startSeconds, own.endSeconds);
    else {
      let after: Timed | undefined;
      for (let n = ayah + 1; n <= last && !after; n++) after = longest.get(n);
      const untimed = after && before ? after.ayah - before.ayah - 1 : 0;
      heard =
        !!before &&
        !!after &&
        after.startSeconds - before.endSeconds >= untimed * UNTIMED_AYAH_SECONDS &&
        covered(spans, before.endSeconds, after.startSeconds);
    }
    if (own) before = own;
    if (!heard) continue;
    const run = out[out.length - 1];
    if (run && run[1] === ayah - 1) run[1] = ayah;
    else out.push([ayah, ayah]);
  }
  return out;
}

type Playing = {
  id: string;
  spans: Span[];
  at: number | null;
  wall: number;
  /** Null until the server has said; empty when none of it is theirs to finish. */
  juz: number[] | null;
  surah: number;
  last: number;
  ayat: Timed[] | null;
  asking: boolean;
  sent: string;
  sentAt: number;
};

const tracks = new Map<string, Playing>();
let account: string | null = null;

type Stored = Record<string, { surah: number; spans: Span[] }>;

function stored(): Stored {
  try {
    const raw = JSON.parse(localStorage.getItem(STORE_KEY) ?? "null") as { account: string; tracks: Stored } | null;
    return raw && raw.account === account ? raw.tracks : {};
  } catch {
    return {};
  }
}

function store(kept: Stored) {
  try {
    const tracks = Object.fromEntries(Object.entries(kept).slice(-KEPT_TRACKS));
    localStorage.setItem(STORE_KEY, JSON.stringify({ account, tracks }));
  } catch {
    // Private mode or full: the stretch being heard is still in memory.
  }
}

function playing(id: string): Playing {
  const held = tracks.get(id);
  if (held) return held;
  const made: Playing = { id, spans: [], at: null, wall: 0, juz: null, surah: 0, last: 0, ayat: null, asking: false, sent: "", sentAt: 0 };
  tracks.set(id, made);
  if (tracks.size > KEPT_TRACKS) tracks.delete(tracks.keys().next().value!);
  return made;
}

/** The recitation `id` is sounding at `seconds`. */
export function juzTick(id: string | null, seconds: number, now = Date.now()): void {
  if (!id || !Number.isFinite(seconds)) return;
  const p = playing(id);
  if (p.juz?.length === 0) return;
  const on = p.at !== null && seconds >= p.at && seconds - p.at <= (now - p.wall) / 1000 + SLACK_SECONDS;
  p.spans = addSpan(p.spans, [on ? p.at! : seconds, seconds]);
  p.at = seconds;
  p.wall = now;
  if (p.juz && now - p.sentAt >= SEND_EVERY_MS) void send(p);
}

/** It paused, ended or jumped: what comes next is a new stretch. */
export function juzRest(id: string | null): void {
  const p = id ? tracks.get(id) : undefined;
  if (!p) return;
  p.at = null;
  if (p.juz?.length) void send(p);
}

/** The server's word on a play that just started. */
export function juzOpen(accountId: string, id: string, open: { surah: number; last: number; juz: number[] } | null | undefined): void {
  account = accountId;
  const p = playing(id);
  p.juz = open?.juz ?? [];
  if (!open) {
    p.spans = [];
    return;
  }
  p.surah = open.surah;
  p.last = open.last;
  for (const s of stored()[id]?.spans ?? []) p.spans = addSpan(p.spans, s);
}

/**
 * A juz was just taken. What was heard of its surahs before now doesn't
 * count, and `loaded`, a recitation of one of them already in the player,
 * counts from here: it sends no new "start" to be told by. Anything else
 * being heard for another juz carries on as it was.
 */
export function juzTaken(accountId: string, juz: number, loaded: { id: string; surah: number; last: number } | null): void {
  account = accountId;
  const surahs = new Set(juzParts(juz).map((p) => p.surah));
  const others = loaded ? (tracks.get(loaded.id)?.juz ?? []) : [];
  for (const [id, p] of tracks) if (surahs.has(p.surah)) tracks.delete(id);
  store(Object.fromEntries(Object.entries(stored()).filter(([, kept]) => !surahs.has(kept.surah))));
  if (!loaded || !surahs.has(loaded.surah)) return;
  tracks.delete(loaded.id);
  juzOpen(accountId, loaded.id, { surah: loaded.surah, last: loaded.last, juz: [...new Set([...others, juz])] });
}

async function send(p: Playing): Promise<void> {
  if (p.asking || !p.juz?.length) return;
  p.asking = true;
  p.sentAt = Date.now();
  let again = false;
  try {
    store({ ...stored(), [p.id]: { surah: p.surah, spans: p.spans } });
    if (!p.ayat) {
      const res = await fetch(`/api/tracks/${p.id}/ayat`);
      if (!res.ok) return;
      const timeline = (await res.json()) as { ayat: Timed[]; method: TimingMethod; followAlong: boolean };
      // Refused where search's verses are: times guessed by whisper, or a
      // timeline that lights the wrong ayah, can't say what was heard.
      if (!MEASURED_METHODS.includes(timeline.method) || !timeline.followAlong) {
        p.juz = [];
        return;
      }
      p.ayat = timeline.ayat;
    }
    const heard = ayatHeard(p.spans, p.ayat, p.last);
    const key = JSON.stringify(heard);
    if (heard.length === 0 || key === p.sent) return;
    const res = await fetch("/api/juz/heard", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ accountId: account, surah: p.surah, heard }),
      keepalive: true,
    });
    if (!res.ok) return;
    p.sent = key;
    // Something more was heard while this was on its way, and it may have
    // been the end of a short surah: nothing else would send it.
    again = p.at === null && JSON.stringify(ayatHeard(p.spans, p.ayat, p.last)) !== key;
    const { done } = (await res.json()) as { done: number[] };
    if (done.length > 0) window.dispatchEvent(new CustomEvent<number[]>(JUZ_DONE_EVENT, { detail: done }));
  } catch {
    // No signal: the stretches are kept, and the next send has all of them.
  } finally {
    p.asking = false;
  }
  if (again) void send(p);
}
