import { keptZone } from "@/lib/day-zone-client";
import { dateKeyIn } from "@/lib/time-zone";

/**
 * Today as YYYY-MM-DD, deliberately not UTC: on the account's own zone
 * (lib/day-zone.ts) once this phone has heard it, else on the device's clock.
 *
 * ListenDay rows are keyed by this. A UTC day boundary falls mid-evening in
 * most timezones and would split or merge a single listening session across
 * two rows, which is exactly what breaks a streak count.
 */
export function localDateKey(d: Date = new Date()): string {
  const zoned = dateKeyIn(keptZone(d) ?? undefined, d);
  if (zoned) return zoned;
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}
