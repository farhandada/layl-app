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
/** Room around the letters, in em of the Arabic: the marks above and below reach past them. */
const PAD_X_EM = 0.18;
const PAD_Y_EM = 0.06;

type Box = { x: number; y: number; w: number; h: number; r: number };

export class WordPatch {
  private pills: HTMLElement[];
  private live = -1;
  private word: HTMLElement | null = null;
  private reducedMotion: boolean;

  constructor(private layer: HTMLElement) {
    this.pills = Array.from(layer.children) as HTMLElement[];
    this.reducedMotion =
      typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
  }

  /**
   * Light `word`. `glide` asks for the patch to travel there, which it does
   * only from the word before it on the same line; anywhere else the old
   * patch fades where it is and the other appears in place.
   */
  show(word: HTMLElement, opts: { glide?: boolean; fadeIn?: boolean } = {}) {
    if (word === this.word && this.live >= 0) return;
    const box = this.measure(word);
    const current = this.live >= 0 ? this.pills[this.live] : null;
    const from = this.word && current ? this.measure(this.word) : null;
    const sameLine =
      from !== null && this.word?.closest("li") === word.closest("li") && Math.abs(from.y - box.y) < box.h * 0.5;

    if (current && sameLine && opts.glide && !this.reducedMotion) {
      current.style.transition = `transform ${GLIDE_MS}ms ${CURVE}, width ${GLIDE_MS}ms ${CURVE}, height ${GLIDE_MS}ms ${CURVE}`;
      place(current, box);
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
    this.word = word;
  }

  /** No word lit: between words' ayat, before the first, or switched off. */
  hide() {
    if (this.live >= 0) fadeOut(this.pills[this.live]);
    this.live = -1;
    this.word = null;
  }

  /** The text moved under it (size, English, a resize): follow at once. */
  relayout() {
    if (this.live < 0 || !this.word) return;
    const pill = this.pills[this.live];
    pill.style.transition = "none";
    place(pill, this.measure(this.word));
  }

  private measure(word: HTMLElement): Box {
    const r = word.getBoundingClientRect();
    const l = this.layer.getBoundingClientRect();
    const em = parseFloat(getComputedStyle(word).fontSize) || 28;
    return {
      x: r.left - l.left - em * PAD_X_EM,
      y: r.top - l.top - em * PAD_Y_EM,
      w: r.width + 2 * em * PAD_X_EM,
      h: r.height + 2 * em * PAD_Y_EM,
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
