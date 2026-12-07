/**
 * Discover's audio as one stream that never has to stop: every passage is
 * appended into a single `<audio>` through Media Source, each in its own
 * stretch of the element's timeline, and a swipe is a jump from one stretch
 * to another. Browser only.
 *
 * **Why.** A passage used to be fetched whole (up to 2 MB once clips ran to
 * two minutes) before it could start, so a thumb moving faster than the
 * downloads — which is how a feed is used — met a wait on every swipe, and so
 * did the first tap after opening the app. The owner: "when I swipe there's
 * like a pause… maybe it's loading" (Nov 2026). Here a passage can start as
 * soon as its opening seconds are in, the rest arrives while it plays, and
 * only the openings of the next few are fetched ahead — a tenth of the data
 * for the passages that get swiped past.
 *
 * **What was measured first** (a probe page run in the iOS Simulator, since
 * the owner asked that nothing be built on a guess): Managed Media Source
 * takes `audio/mpeg`; a piece is placed exactly where its offset says
 * (200.000); a jump between stretches sounds in 80-100 ms; an append while
 * playing takes 3-7 ms; and a passage appended as an opening, then another
 * passage's data, then its own rest, comes out as one buffered range and
 * plays across the join with no stall. It also showed what this is *not*
 * for: starting an element cold takes ~95 ms on iOS, the same as a jump, so
 * the wait was never the audio engine. It was the data.
 *
 * **Only whole frames are appended.** MP3 has no container: the decoder is
 * handed frames and numbers them from the offset it is given. Pieces of
 * different passages are appended in whatever order they arrive, so a piece
 * must never end mid-frame — the next thing appended would be read as that
 * frame's other half. `wholeFrames` (lib/clip-bytes.ts) decides where a piece
 * stops and how much audio it is, which is also how a passage's next piece
 * is placed exactly on the end of its last.
 *
 * Where a recitation can't be cut by bytes (a `Xing` head) or the browser
 * has no Media Source for MP3, lib/clip-audio.ts plays the passage the older
 * way, from a file of its own.
 */
import type { FeedClip } from "@/lib/clip-feed";
import { CLIP_SECTION_MAX_SECONDS } from "@/lib/clips";
import { TAGGED_DELAY_SECONDS, clipRange, findFrame, wholeFrames, type Mp3Head } from "@/lib/clip-bytes";
import { levelSteps } from "@/lib/levelled-audio";
import { levelBuffer } from "@/lib/mp3-gain";
import { headOf, rangeOf, rangeResponse } from "@/lib/clip-fetch";
import { mark, note } from "@/lib/clip-diag";

/**
 * Each passage's stretch of the timeline: longer than any passage can be,
 * read off the cap itself so the two can't drift apart again.
 *
 * It was a fixed 150 while passages ran to two minutes. When one section
 * alone was let run to three (832a418, Dec 6 2026) this stayed 150, and a
 * passage over 150s wrote its last seconds over the start of the next
 * passage's stretch. The owner's recording, Dec 7 2026: Majid Rahman's
 * Al-Ghashiyah on screen, ayah 1 and 2 lit, and for five seconds what
 * sounded was another reciter finishing Al-An'am 6:54-55 — the tail of the
 * passage before it — until 88:3, its own, came through. `pnpm
 * test:clip-stream`. The margin is the lead and tail a range is fetched
 * with, the 2000 bytes past the end, and room to spare.
 */
export const SLOT_SECONDS = CLIP_SECTION_MAX_SECONDS + 30;
/**
 * How much of a passage is fetched before it is anyone's turn. Eight
 * seconds is 64 KB at mp3quran's usual bitrate and 160 KB at an upload's:
 * small enough to hold for the next few passages at once, and long enough
 * that the rest, asked for the moment the passage starts, is there well
 * before it is needed on any connection that can keep up with the bitrate.
 */
const OPENING_SECONDS = 8;
/** The rest is appended in pieces of about this many bytes. */
const PIECE_BYTES = 64_000;
/** Enough appended to start on. */
const STARTABLE_SECONDS = 0.5;

type Slot = {
  clip: FeedClip;
  /** Where this passage begins on the element's timeline. */
  at: number;
  /** The recitation's time at `at`: add to (currentTime − at). */
  offset: number;
  /** Seconds appended so far, all contiguous from `at`. */
  seconds: number;
  /** File offset after everything received, and where the passage ends. */
  next: number;
  to: number;
  /** Received but not yet a whole frame. */
  left: Uint8Array;
  head: Mp3Head | null;
  opening: Promise<void>;
  done: boolean;
  failed: boolean;
};

type Source = {
  ms: MediaSource;
  sb: SourceBuffer;
};

const MediaSourceCtor = (): (new () => MediaSource) | null => {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { ManagedMediaSource?: typeof MediaSource; MediaSource?: typeof MediaSource };
  // iPhones have only the managed kind; it is used wherever it exists.
  const ctor = w.ManagedMediaSource ?? w.MediaSource;
  return ctor && ctor.isTypeSupported("audio/mpeg") ? ctor : null;
};

export function streamSupported(): boolean {
  return MediaSourceCtor() !== null;
}

export type ClipStream = ReturnType<typeof createStream>;

export function createStream(el: HTMLAudioElement) {
  const slots = new Map<string, Slot>();
  let count = 0;
  let active: string | null = null;
  let last: Slot | null = null;
  let queue: Promise<unknown> = Promise.resolve();
  let streaming: { slot: Slot; stop: AbortController } | null = null;
  let broken = false;
  /** Whether the element has been moved to the sounding passage's stretch. */
  let seated = false;
  /** The passage the element was moved to ahead of being asked to play it. */
  let ahead: string | null = null;

  const source: Promise<Source> = new Promise((resolve, reject) => {
    const Ctor = MediaSourceCtor();
    if (!Ctor) return reject(new Error("no Media Source for audio/mpeg"));
    const ms = new Ctor();
    // Managed Media Source refuses to attach without one of these.
    el.disableRemotePlayback = true;
    el.src = URL.createObjectURL(ms);
    const timer = window.setTimeout(() => reject(new Error("Media Source never opened")), 5000);
    ms.addEventListener(
      "sourceopen",
      () => {
        window.clearTimeout(timer);
        try {
          resolve({ ms, sb: ms.addSourceBuffer("audio/mpeg") });
        } catch (err) {
          reject(err);
        }
      },
      { once: true },
    );
  });
  /** The same, once it has opened: for asking what is really in the buffer. */
  let opened: Source | null = null;
  void source.then((src) => {
    opened = src;
    // Managed Media Source may throw buffered audio away when it likes, a
    // phone short of memory with the app in the background above all. It
    // says so here; written on the panel, since nothing else would show it.
    src.sb.addEventListener("bufferedchange", (e) => {
      const gone = (e as Event & { removedRanges?: TimeRanges }).removedRanges;
      if (!gone || gone.length === 0) return;
      const r: string[] = [];
      for (let i = 0; i < gone.length; i++) r.push(`${gone.start(i).toFixed(1)}-${gone.end(i).toFixed(1)}`);
      note(`  buffer lost ${r.join(" ")} (page ${document.hidden ? "hidden" : "shown"})`);
    });
    // Its own handler: `.then` makes a second promise, which rejects with
    // `source` and which the catch below does not cover, so a stream that
    // never opened was an unhandled rejection on every such page (seen in
    // the dev log, Nov 22 2026). The failure itself is recorded below.
  }, () => {});
  source.catch((err) => {
    broken = true;
    note(`MEDIA SOURCE FAILED: ${String((err as Error)?.message ?? err)}`);
  });

  /** One thing at a time on the source buffer, in the order asked. */
  const inTurn = <T>(work: (s: Source) => Promise<T>): Promise<T> => {
    const run = queue.then(() => source).then(work);
    queue = run.catch(() => {});
    return run;
  };
  const settled = (sb: SourceBuffer) =>
    new Promise<void>((resolve, reject) => {
      const done = () => {
        sb.removeEventListener("updateend", done);
        sb.removeEventListener("error", failed);
        resolve();
      };
      const failed = () => {
        sb.removeEventListener("updateend", done);
        sb.removeEventListener("error", failed);
        reject(new Error("the source buffer refused an append"));
      };
      sb.addEventListener("updateend", done);
      sb.addEventListener("error", failed);
    });

  /** Appends whole frames to a passage's stretch, on the end of what it has. */
  const append = (slot: Slot, frames: Uint8Array, seconds: number) =>
    inTurn(async ({ sb }) => {
      if (!slots.has(slot.clip.id) || frames.length === 0) return;
      // Consecutive pieces of one passage simply follow on. When the last
      // thing appended was somebody else's, the offset is restated — and the
      // type is declared again, because the other passage may be another
      // recording in another format (64 kbps mono beside 160 kbps stereo is
      // ordinary here) and MP3 has nothing in the stream to announce that.
      // Without it the buffer quietly keeps a twentieth of a second of the
      // new passage and drops the rest: measured, 0.05s kept of 7.97s
      // appended, in Playwright's WebKit and in the iOS Simulator alike, and
      // all 7.97s with it.
      if (last !== slot) {
        mark("changeType");
        sb.changeType?.("audio/mpeg");
        sb.timestampOffset = slot.at + slot.seconds;
      }
      last = slot;
      const done = settled(sb);
      mark(`append ${Math.round(frames.length / 1024)}K`);
      sb.appendBuffer(frames as BufferSource);
      await done;
      mark("appended");
      slot.seconds += seconds;
    });

  /** Takes what whole frames there are off the front of a slot's bytes. */
  const flush = async (slot: Slot, final: boolean) => {
    if (slot.left.length < (final ? 1 : PIECE_BYTES)) return;
    let from = 0;
    let w = wholeFrames(slot.left, 0);
    if (w.end === 0 && slot.left.length > 4000) {
      // Lost its place (it shouldn't): find the next frame rather than stall.
      from = Math.max(0, findFrame(slot.left, 1));
      w = wholeFrames(slot.left, from);
    }
    if (w.end <= from) return;
    // Never into the next passage's stretch, whatever a passage turns out
    // to hold: cut short is a passage that ends early, spilled over is
    // another passage sounding under the wrong slide.
    if (slot.seconds + w.seconds > SLOT_SECONDS - 1) {
      note(`  ${slot.clip.track.surahName ?? "?"} ${slot.clip.ayahFrom} longer than its stretch: stopped at ${slot.seconds.toFixed(1)}s`);
      slot.left = new Uint8Array(0);
      slot.done = true;
      if (streaming?.slot === slot) streaming.stop.abort();
      return;
    }
    // Levelled by the bytes before it's appended (lib/mp3-gain.ts): a piece
    // is whole frames, so it starts on a header.
    const piece = levelBuffer(slot.left.slice(from, w.end), levelSteps(slot.clip.track));
    slot.left = slot.left.slice(w.end);
    await append(slot, piece, w.seconds);
  };

  const openSlot = (clip: FeedClip): Slot => {
    const slot: Slot = {
      clip,
      at: count++ * SLOT_SECONDS,
      offset: clip.startSeconds,
      seconds: 0,
      next: 0,
      to: 0,
      left: new Uint8Array(0),
      head: null,
      opening: Promise.resolve(),
      done: false,
      failed: false,
    };
    slot.opening = (async () => {
      const t0 = performance.now();
      const head = await headOf(clip.track.audioUrl);
      const headMs = Math.round(performance.now() - t0);
      if (!head) throw new Error("this recitation can't be cut by bytes");
      slot.head = head;
      const { from, to } = clipRange(head, clip.startSeconds, clip.endSeconds);
      const openTo = Math.min(to, from + Math.ceil(OPENING_SECONDS * head.bytesPerSecond));
      const bytes = await rangeOf(clip.track.audioUrl, from, openTo);
      if (!bytes) throw new Error("the host gave no byte range");
      const at = findFrame(bytes);
      if (at < 0) throw new Error("no audio frame in the passage's opening");
      slot.offset = (from + at - head.firstAudio) / head.bytesPerSecond - (head.tagged ? TAGGED_DELAY_SECONDS : 0);
      slot.to = to;
      slot.next = from + bytes.length;
      slot.left = bytes.slice(at);
      await flush(slot, true);
      if (slot.next >= slot.to) slot.done = true;
      note(`  opening ${clip.track.surahName ?? "?"} ${clip.ayahFrom}: head ${headMs} ms, ${Math.round(bytes.length / 1024)} KB in ${Math.round(performance.now() - t0 - headMs)} ms, ${(head.bytesPerSecond * 8) / 1000} kbps`);
    })();
    slot.opening.catch(() => {
      slot.failed = true;
    });
    slots.set(clip.id, slot);
    return slot;
  };

  /** Brings in the rest of the passage that is sounding, and only that one. */
  const pump = () => {
    const slot = active ? slots.get(active) : undefined;
    if (!slot || slot.done || slot.failed) return;
    if (streaming) {
      if (streaming.slot === slot) return;
      // Somebody else's rest: it can wait, where it stopped is kept.
      streaming.stop.abort();
    }
    const stop = new AbortController();
    streaming = { slot, stop };
    void (async () => {
      try {
        await slot.opening;
        if (slot.next >= slot.to) return;
        const restFrom = slot.next;
        const restAt = performance.now();
        const res = await rangeResponse(slot.clip.track.audioUrl, slot.next, slot.to, stop.signal);
        const reader = res?.body?.getReader();
        if (!reader) throw new Error("no rest to read");
        for (;;) {
          const { value, done } = await reader.read();
          // Stopped while this was on its way: `wake` has begun again from
          // `slot.next`, and these bytes would be appended twice.
          if (stop.signal.aborted) return;
          if (done) break;
          const joined = new Uint8Array(slot.left.length + value.length);
          joined.set(slot.left);
          joined.set(value, slot.left.length);
          slot.left = joined;
          slot.next += value.length;
          await flush(slot, false);
        }
        await flush(slot, true);
        slot.done = true;
        note(`  rest of ${slot.clip.track.surahName ?? "?"} ${slot.clip.ayahFrom}: ${Math.round((slot.to - restFrom) / 1024)} KB in ${Math.round(performance.now() - restAt)} ms`);
      } catch {
        // Stopped for another passage, or the connection dropped: what is in
        // stays in, and the next `pump` carries on from `slot.next`.
      } finally {
        if (streaming?.stop === stop) streaming = null;
      }
    })();
  };

  return {
    /** False once Media Source has failed here: the caller plays another way. */
    usable: () => !broken,
    /** Starts fetching a passage's opening. Safe to call again. */
    prepare(clip: FeedClip): Promise<void> {
      return (slots.get(clip.id) ?? openSlot(clip)).opening;
    },
    /** Whether a passage could start this instant. */
    ready(clip: FeedClip): boolean {
      const slot = slots.get(clip.id);
      return !!slot && !slot.failed && slot.seconds >= STARTABLE_SECONDS;
    },
    /** Whether a passage can't be played this way at all. */
    failed(clip: FeedClip): boolean {
      return slots.get(clip.id)?.failed === true;
    },
    /**
     * Makes a passage the one that sounds, from its start. play() is called
     * before this returns, so a tap that leads here is the gesture iOS wants
     * even when the passage's opening is still on its way.
     */
    start(clip: FeedClip): Promise<void> {
      const slot = slots.get(clip.id) ?? openSlot(clip);
      active = clip.id;
      seated = false;
      pump();
      if (slot.seconds >= STARTABLE_SECONDS) {
        // Already there (`seat`): no seek, so the tap is play() and nothing
        // else. A seek is run even to the time the element is already at.
        if (ahead === clip.id && !el.seeking && Math.abs(el.currentTime - slot.at) < 0.05) {
          mark("seated ahead");
        } else {
          mark("seek");
          el.currentTime = slot.at;
        }
        ahead = null;
        seated = true;
        // Heard again, after a start that was held silent (below).
        el.muted = false;
        mark("play");
        const playing = el.play();
        mark("play returned");
        return playing;
      }
      // Held silent until this passage is in place. Left as it was, the
      // passage swiped away from played on under the new slide until this
      // one's opening came (pnpm test:clip-stream: its clock ran on in the
      // old stretch, 2.04 → 2.74s, with the new opening still on its way) —
      // the other way the owner's "not even the same ayah nor reciter"
      // could happen (Dec 7 2026). Muted, not paused and not moved: a pause
      // is the listener's to give (the feed shows it), and moving the
      // element past what is buffered ends it, which pauses it too (seen:
      // pnpm test:discover-return failing one run in two). `muted` is
      // obeyed on iOS, where `volume` is not. play() is still asked inside
      // the gesture.
      mark("muted until placed");
      el.muted = true;
      const asked = el.play();
      asked.catch(() => {});
      return slot.opening.then(() => {
        if (active !== clip.id) return;
        el.currentTime = slot.at;
        seated = true;
        el.muted = false;
        return el.play();
      });
    },
    /**
     * Moves the element to a passage's start once its opening is in, without
     * playing it and without fetching its rest: for the passage the feed
     * will open on, before the tab is tapped.
     *
     * An experiment (Nov 20 2026). On the owner's phone the tab's tap takes
     * 0.5s to sound against a swipe's 0.3: the seek lands at ~0.19s and the
     * clock moves ~0.33s after that, where a swipe's moves ~0.05s after its
     * seek. Whether the seek and the start from paused add up or overlap
     * the panel could not say. With the seek done here, the tap's "tab
     * start" line has no seek in it, and "tab → sound" says which: about
     * 0.33s if they added, still 0.5 if they overlapped. If it is still
     * 0.5, take this out.
     */
    seat(clip: FeedClip): void {
      const slot = slots.get(clip.id);
      if (!slot || active !== null || slot.seconds < STARTABLE_SECONDS || !el.paused) return;
      ahead = clip.id;
      if (Math.abs(el.currentTime - slot.at) >= 0.05) el.currentTime = slot.at;
    },
    /** The recitation's time for the passage that is sounding. */
    time(): number {
      const slot = active ? slots.get(active) : undefined;
      return slot ? el.currentTime - slot.at + slot.offset : 0;
    },
    /** Back to the sounding passage's start, to go round again. */
    restart(): void {
      const slot = active ? slots.get(active) : undefined;
      if (slot) el.currentTime = slot.at;
    },
    /**
     * Moves the sounding passage to a time in the recitation, within what
     * has arrived of it: the listener dragging the progress line.
     */
    seek(t: number): void {
      const slot = active ? slots.get(active) : undefined;
      if (!slot) return;
      mark("seek");
      el.currentTime = slot.at + Math.min(Math.max(0, t - slot.offset), Math.max(0, slot.seconds - 0.3));
    },
    /**
     * Whether a passage's audio is really where the books say it is.
     *
     * `seconds` is what was appended, not what is still there. The owner
     * left the app with a passage playing, came back, tapped play and
     * nothing happened, twice, until the app was closed (Nov 2026): play()
     * on a buffer that had been emptied waits for data nobody is going to
     * send, since by the books it all arrived long ago. Not reproduced in
     * the Simulator, which is never short of memory; reproduced by emptying
     * the buffer by hand (`evict`, pnpm test:phone).
     */
    intact(clip: FeedClip): boolean {
      const slot = slots.get(clip.id);
      if (!slot || slot.seconds < STARTABLE_SECONDS) return true;
      if (!opened) return true;
      const end = slot.at + slot.seconds;
      const at = active === clip.id && seated ? Math.min(Math.max(el.currentTime, slot.at), end - 0.2) : slot.at;
      const need = Math.min(at + 1, end - 0.1);
      let b: TimeRanges;
      try {
        b = opened.sb.buffered;
      } catch {
        return false;
      }
      for (let i = 0; i < b.length; i++) if (b.start(i) <= at + 0.1 && b.end(i) >= need) return true;
      return false;
    },
    /** Whether the whole stream is gone: the source closed or the element failed. */
    dead: () => broken || !!el.error || (!!opened && opened.ms.readyState !== "open"),
    /** Forgets a passage, so the next start fetches and places it afresh. */
    drop(clip: FeedClip): void {
      const slot = slots.get(clip.id);
      if (!slot) return;
      slots.delete(clip.id);
      if (streaming?.slot === slot) streaming.stop.abort();
      if (last === slot) last = null;
      if (active === clip.id) {
        active = null;
        seated = false;
      }
      void inTurn(async ({ ms, sb }) => {
        if (ms.readyState !== "open") return;
        const done = settled(sb);
        sb.remove(slot.at, slot.at + SLOT_SECONDS - 1);
        await done;
      }).catch(() => {});
    },
    /** For pnpm test:phone: empties the buffer behind the books' back. */
    evict(): Promise<void> {
      return inTurn(async ({ sb }) => {
        const done = settled(sb);
        sb.remove(0, 1e9);
        await done;
      });
    },
    /**
     * Begins the sounding passage's rest again from where it had got to.
     * For coming back to the app: a download under way when the phone put
     * the page to sleep may never say another word, neither data nor an
     * end, and while it is "under way" nothing else fetches the rest.
     */
    wake(): void {
      if (streaming) {
        streaming.stop.abort();
        streaming = null;
      }
      pump();
    },
    activeId: () => active,
    /** Whether the clock is the sounding passage's yet. */
    placed: () => seated,
    /** Lets go of every passage but the ones named and the one sounding. */
    keep(ids: string[]): void {
      const held = new Set(ids);
      for (const [id, slot] of slots) {
        if (held.has(id) || id === active) continue;
        slots.delete(id);
        if (streaming?.slot === slot) streaming.stop.abort();
        if (last === slot) last = null;
        if (slot.seconds > 0) {
          void inTurn(async ({ sb }) => {
            const done = settled(sb);
            mark("remove");
            sb.remove(slot.at, slot.at + SLOT_SECONDS - 1);
            await done;
            mark("removed");
          }).catch(() => {});
        }
      }
    },
  };
}
