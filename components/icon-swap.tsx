import type { ReactNode } from "react";

/**
 * Two icons for one control's two states, morphing between them (the
 * `.icon-swap` rule in app/globals.css): play/pause, the heart. Both stay
 * mounted, so a swap is a 160ms crossfade with a little scale and blur rather
 * than a glyph replaced in one frame.
 */
export default function IconSwap({ on, onIcon, offIcon }: { on: boolean; onIcon: ReactNode; offIcon: ReactNode }) {
  return (
    <span className="icon-swap" aria-hidden>
      <span data-shown={on ? "true" : "false"}>{onIcon}</span>
      <span data-shown={on ? "false" : "true"}>{offIcon}</span>
    </span>
  );
}
