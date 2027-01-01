/**
 * Time listened, as a person reads it: "45 min", "5 h 26 min", "37 h 12 min".
 *
 * The owner, Nov 27 2026: "326 minutes" for the top reciter reads like a
 * counter, not a time. Under an hour stays minutes; past it, hours and
 * minutes, as Screen Time and Spotify's own stats write it. The minutes stay
 * however many hours there are: they were left off from ten hours until the
 * owner asked for them everywhere (Dec 31 2026). One rule for every place
 * listening is counted, so the same figure never reads two ways on two
 * screens.
 *
 * Takes whole minutes, because every caller already has them, rounded or
 * floored by its own rule (a circle floors, so its ranking is on what is
 * shown).
 */
export function listenParts(minutes: number): { value: number; unit: "h" | "min" }[] {
  const total = Math.max(0, Math.floor(minutes));
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h === 0) return [{ value: m, unit: "min" }];
  if (m === 0) return [{ value: h, unit: "h" }];
  return [
    { value: h, unit: "h" },
    { value: m, unit: "min" },
  ];
}

/** "45 min", "5 h 26 min", "37 h 12 min", "37 h" on the hour. */
export function listenTime(minutes: number): string {
  return listenParts(minutes)
    .map((p) => `${p.value} ${p.unit}`)
    .join(" ");
}

/** The same, packed for a label on the circle's sky: "45m", "5h 26m". */
export function listenTimeShort(minutes: number): string {
  return listenParts(minutes)
    .map((p) => `${p.value}${p.unit === "h" ? "h" : "m"}`)
    .join(" ");
}

/**
 * A large time kept on one line: 44px until it is wider than its room, then
 * only as small as it needs. "479 h 20 min" broke in two on Profile at 375px,
 * and "23 h 58 min" in the day sheet at 320px, once minutes were kept past
 * ten hours (Dec 31 2026). `taken` is the width everything else on the line
 * uses, in px; 0.52em is a character of it, bold and tightened. `most` is the
 * size it has when there is room: Profile's is 34 (the owner, Dec 31 2026).
 */
export function bigTimeSize(text: string, taken: number, most = 44): string {
  return `min(${most}px, calc((100vw - ${taken}px) / ${(text.length * 0.52).toFixed(2)}))`;
}
