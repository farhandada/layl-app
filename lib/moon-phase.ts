/**
 * Tonight's moon, for the welcome and sign-in sky: how much of it is lit and
 * which side. Pure arithmetic on the date, no service asked.
 *
 * Mean lunar month from a known new moon (6 Jan 2000, 18:14 UTC). The real
 * moon runs up to about 14 hours either side of the mean, which moves the
 * lit fraction by a few percent — invisible at this size, and the name only
 * changes on the day it would anyway. `pnpm test:ayah-of-the-day` holds it
 * to published new and full moons.
 */
const SYNODIC_DAYS = 29.530588853;
const KNOWN_NEW_MOON_MS = Date.UTC(2000, 0, 6, 18, 14);

export type MoonPhase = {
  /** 0 to 1, how much of the disc is lit. */
  lit: number;
  /** Lit on the right (growing) rather than the left (shrinking). */
  waxing: boolean;
  /** Days since the new moon, 0 to 29.5. */
  age: number;
  name: string;
};

export function moonPhase(at: Date): MoonPhase {
  const days = (at.getTime() - KNOWN_NEW_MOON_MS) / 86_400_000;
  const age = ((days % SYNODIC_DAYS) + SYNODIC_DAYS) % SYNODIC_DAYS;
  const lit = (1 - Math.cos((2 * Math.PI * age) / SYNODIC_DAYS)) / 2;
  const waxing = age < SYNODIC_DAYS / 2;
  return { lit, waxing, age, name: phaseName(age) };
}

function phaseName(age: number): string {
  // Eight names, each owning an eighth of the month centred on its moment.
  const names = [
    "New moon",
    "Waxing crescent",
    "First quarter",
    "Waxing gibbous",
    "Full moon",
    "Waning gibbous",
    "Last quarter",
    "Waning crescent",
  ];
  return names[Math.round((age / SYNODIC_DAYS) * 8) % 8];
}
