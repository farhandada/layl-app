/**
 * One tap of the phone's haptic engine, for a control that isn't a switch.
 *
 * The web has no haptics on iOS (`navigator.vibrate` doesn't exist there).
 * The one way in is Safari's own `<input type="checkbox" switch>` (17.4+),
 * which taps the engine whenever it is flipped, and flipping it through its
 * label counts: so a switch nobody sees is made, its label clicked, and both
 * thrown away. It has to be called inside the tap's own handler, while the
 * touch still counts as the person's. Auto scroll gets the same tap from a
 * real switch under the finger (components/auto-scroll-switch.tsx); Follow
 * stays a button, so it asks this way (Dec 14 2026).
 *
 * Anywhere else (Android, a desktop, an older iOS) this flips an unseen
 * checkbox and nothing is felt. Nothing on a Mac can feel it either: the
 * Simulator has no engine, so this is confirmed only on a phone in the hand.
 */
export function tapHaptic(): void {
  if (typeof document === "undefined") return;
  try {
    const label = document.createElement("label");
    label.setAttribute("aria-hidden", "true");
    label.style.display = "none";
    const input = document.createElement("input");
    input.type = "checkbox";
    input.setAttribute("switch", "");
    label.appendChild(input);
    // Outside the page's own layers, so no pager or sheet sees the click.
    document.head.appendChild(label);
    label.click();
    label.remove();
  } catch {
    // A feel is never worth a failed tap.
  }
}
