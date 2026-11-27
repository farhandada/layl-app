/**
 * Time listened, as a person reads it: "45 min", "5 h 26 min", "37 h".
 *
 * The owner, Nov 27 2026: "326 minutes" for the top reciter reads like a
 * counter, not a time. Under an hour stays minutes; past it, hours and
 * minutes, as Screen Time and Spotify's own stats write it. From ten hours
 * the minutes are left off: at that size they are noise, and a list's right
 * edge stays short. One rule for every place listening is counted, so the
 * same figure never reads two ways on two screens.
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
  if (h >= 10 || m === 0) return [{ value: h, unit: "h" }];
  return [
    { value: h, unit: "h" },
    { value: m, unit: "min" },
  ];
}

/** "45 min", "5 h 26 min", "37 h". */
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
