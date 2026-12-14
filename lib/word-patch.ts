/**
 * The patch behind the word being recited, in Follow along (client only).
 *
 * Two patches in one layer behind the ayat, so the light can do the two
 * things it needs: glide to the next word along a line, and leave one place
 * while it appears at another (a line break, a new ayah, a seek). A
 * background on the word itself could only blink from word to word, which
 * the owner found didn't fit (Dec 1 2026: "a little bit more seamless").
 *
 * Moves only on word *starts*: an end is the last letter's first frame, not
 * a held note's end (scripts/word_times.py), so nothing waits on one.
 *
 * Driven straight on the DOM, a frame at a time, by components/follow-along;
 * React renders the layer once and never the motion.
 */

/** The app's sheet curve (CLAUDE.md, sheet motion): quick off the mark, soft landing. */
const CURVE = "cubic-bezier(0.32, 0.72, 0, 1)";
/** A glide to the next word. Short: it starts on the word's served start. */
const GLIDE_MS = 200;
/** A patch leaving. On at once, off with a fade, as the ayah light is. */
const FADE_OUT_MS = 220;
/** Switched on by hand: arriving on a tap, a fade reads as the switch answering. */
const FADE_IN_MS = 160;
/** Onto the next line of the same ayah: both patches cross over this long. */
const WRAP_MS = 280;
/** Room around the letters, in em of the Arabic: the marks above and below reach past them. */
const PAD_X_EM = 0.18;
const PAD_Y_EM = 0.06;

type Box = { x: number; y: number; w: number; h: number; r: number };

export class WordPatch {
  private pills: HTMLElement[];
  private live = -1;
  /** What is lit: one word, or the words of a group lit together. */
  private words: HTMLElement[] = [];
  /**
   * A group that runs onto more lines has a patch on each: the first line's
   * is one of the two pills, the rest are copies made here as needed (an
   * ayah partly lit, lib/word-light.ts; the owner, Dec 14 2026: the words
   * not proven "light together").
   */
  private more: HTMLElement[] = [];
  private moreLive = 0;
  private reducedMotion: boolean;

  constructor(private layer: HTMLElement) {
    this.pills = Array.from(layer.children) as HTMLElement[];
    this.reducedMotion =
      typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
  }

  /**
   * Light `target`: a word, or several lit together. `glide` asks for the
   * patch to travel there, which it does only from the word before it on
   * the same line. From the word before on the line above, the two
   * crossfade; anywhere else (a new ayah, a seek) the old patch fades where
   * it is and the other appears in place.
   */
  show(target: HTMLElement | HTMLElement[], opts: { glide?: boolean; fadeIn?: boolean } = {}) {
    const words = Array.isArray(target) ? target : [target];
    if (words.length === 0) return this.hide();
    if (this.live >= 0 && words.length === this.words.length && words.every((w, i) => w === this.words[i])) return;
    const [box, ...rest] = this.lines(words);
    const current = this.live >= 0 ? this.pills[this.live] : null;
    // Where the light is now: the last line of what was lit, which is where
    // the next word carries on from.
    const was = this.words.length ? this.lines(this.words) : [];
    const from = current && was.length ? was[was.length - 1] : null;
    const sameAyah = this.words[0]?.closest("li") === words[0].closest("li");
    const sameLine = from !== null && sameAyah && Math.abs(from.y - box.y) < box.h * 0.5;

    // The word after, a line down in the same ayah (a glide asks for the next word).
    const nextLine = from !== null && !sameLine && sameAyah && box.y > from.y;
    // Only one patch travels: from a group on several lines the others fade.
    if (current && sameLine && was.length === 1 && opts.glide && !this.reducedMotion) {
      current.style.transition = `transform ${GLIDE_MS}ms ${CURVE}, width ${GLIDE_MS}ms ${CURVE}, height ${GLIDE_MS}ms ${CURVE}`;
      place(current, box);
    } else if (current && (nextLine || sameLine) && opts.glide && !this.reducedMotion) {
      // Onto the next line: the two cross, the old fading where it was as the
      // new fades in under the next word. Off-then-on read as a jump here
      // (owner, Dec 3 2026: "cleaner" from the top line to the lower; picked
      // this crossfade over a carry-over slide).
      current.style.transition = `opacity ${WRAP_MS}ms ease-out`;
      current.style.opacity = "0";
      this.live = this.live === 0 ? 1 : 0;
      const next = this.pills[this.live];
      next.style.transition = "none";
      place(next, box);
      next.style.opacity = "0";
      void next.offsetWidth; // the new place lands before it shows
      next.style.transition = `opacity ${WRAP_MS}ms ease-out`;
      next.style.opacity = "1";
    } else {
      if (current) fadeOut(current);
      this.live = this.live === 0 ? 1 : 0;
      const next = this.pills[this.live];
      next.style.transition = "none";
      place(next, box);
      next.style.opacity = "0";
      void next.offsetWidth; // the new place lands before it shows
      next.style.transition = opts.fadeIn ? `opacity ${FADE_IN_MS}ms ease-out` : "none";
      next.style.opacity = "1";
    }
    this.restOf(rest, opts.glide && !this.reducedMotion ? WRAP_MS : opts.fadeIn ? FADE_IN_MS : 0);
    this.words = words;
  }

  /** No word lit: between words' ayat, before the first, or switched off. */
  hide() {
    if (this.live >= 0) fadeOut(this.pills[this.live]);
    this.restOf([], 0);
    this.live = -1;
    this.words = [];
  }

  /** The text moved under it (size, English, a resize): follow at once. */
  relayout() {
    if (this.live < 0 || !this.words.length) return;
    const [box, ...rest] = this.lines(this.words);
    const pill = this.pills[this.live];
    pill.style.transition = "none";
    place(pill, box);
    if (rest.length !== this.moreLive) return this.restOf(rest, 0);
    rest.forEach((b, i) => {
      this.more[i].style.transition = "none";
      place(this.more[i], b);
    });
  }

  /** The patches for a group's lines after its first: placed, the old ones faded. */
  private restOf(boxes: Box[], fadeMs: number) {
    while (this.more.length < boxes.length) {
      const copy = this.pills[0].cloneNode(false) as HTMLElement;
      copy.style.opacity = "0";
      this.layer.appendChild(copy);
      this.more.push(copy);
    }
    this.more.forEach((pill, i) => {
      if (i >= boxes.length) {
        if (i < this.moreLive) fadeOut(pill);
        return;
      }
      pill.style.transition = "none";
      place(pill, boxes[i]);
      pill.style.opacity = "0";
      void pill.offsetWidth;
      pill.style.transition = fadeMs ? `opacity ${fadeMs}ms ease-out` : "none";
      pill.style.opacity = "1";
    });
    this.moreLive = boxes.length;
  }

  /** One box per line the words stand on, top line first. */
  private lines(words: HTMLElement[]): Box[] {
    const out: Box[] = [];
    for (const word of words) {
      const b = this.measure(word);
      const line = out.find((o) => Math.abs(o.y - b.y) < b.h * 0.5);
      if (!line) {
        out.push(b);
        continue;
      }
      const right = Math.max(line.x + line.w, b.x + b.w);
      const bottom = Math.max(line.y + line.h, b.y + b.h);
      line.x = Math.min(line.x, b.x);
      line.y = Math.min(line.y, b.y);
      line.w = right - line.x;
      line.h = bottom - line.y;
    }
    return out.sort((p, q) => p.y - q.y);
  }

  private measure(word: HTMLElement): Box {
    const r = word.getBoundingClientRect();
    const l = this.layer.getBoundingClientRect();
    const em = parseFloat(getComputedStyle(word).fontSize) || 28;
    // Discover shrinks a long ayah with CSS `zoom` (lib/fit-ayah.ts), layer
    // and all. The rectangles are then in screen pixels and the patch is
    // placed in the layer's own, `zoom` times larger; how the two differ is
    // read off the layer, since browsers disagree on what a rectangle
    // inside a zoomed box reports. 1 everywhere else (within rounding).
    const ratio = this.layer.offsetWidth > 0 ? l.width / this.layer.offsetWidth : 1;
    const k = Math.abs(ratio - 1) < 0.02 ? 1 : ratio;
    return {
      x: (r.left - l.left) / k - em * PAD_X_EM,
      y: (r.top - l.top) / k - em * PAD_Y_EM,
      w: r.width / k + 2 * em * PAD_X_EM,
      h: r.height / k + 2 * em * PAD_Y_EM,
      r: em * 0.5,
    };
  }
}

function place(pill: HTMLElement, b: Box) {
  pill.style.transform = `translate(${b.x}px, ${b.y}px)`;
  pill.style.width = `${b.w}px`;
  pill.style.height = `${b.h}px`;
  pill.style.borderRadius = `${b.r}px`;
}

function fadeOut(pill: HTMLElement) {
  pill.style.transition = `opacity ${FADE_OUT_MS}ms ease-out`;
  pill.style.opacity = "0";
}
