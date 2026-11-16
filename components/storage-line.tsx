/**
 * How much of the audio storage is used, on the screen where more gets added.
 *
 * The app refuses a write once the quota is reached (see `reserveBytes` in
 * lib/storage.ts), and until Nov 2026 that refusal was the first anyone heard
 * of it: nothing showed how close the library was, so the ceiling could only
 * be discovered by hitting it mid-import. One line, where the decision to add
 * something is being made.
 *
 * Shown nowhere when nothing is counted — local disk in development isn't
 * metered, and "0 MB of 8 GB" there would be a number that means nothing.
 */
export default function StorageLine({
  usedBytes,
  quotaBytes,
}: {
  usedBytes: number;
  quotaBytes: number;
}) {
  if (usedBytes <= 0 || quotaBytes <= 0) return null;

  const fraction = Math.min(1, usedBytes / quotaBytes);
  // Past this the bar turns: roughly thirty recitations from the ceiling at
  // the ~28MB a stored recitation averages.
  const nearlyFull = fraction >= 0.9;

  return (
    <div className="mt-8" aria-label="Storage used">
      <div className="mb-1.5 flex items-baseline justify-between text-xs text-muted">
        <span>Storage</span>
        <span className="tabular-nums">
          {formatBytes(usedBytes)} of {formatBytes(quotaBytes)} used
        </span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-surface-2">
        <div
          className={`h-full rounded-full ${nearlyFull ? "bg-amber-400" : "bg-accent"}`}
          style={{ width: `${Math.max(2, fraction * 100)}%` }}
        />
      </div>
      {nearlyFull && (
        <p className="mt-1.5 text-xs text-amber-400">
          Nearly full — new recitations are refused once this runs out.
        </p>
      )}
    </div>
  );
}

function formatBytes(bytes: number): string {
  const gb = bytes / 1024 ** 3;
  if (gb >= 1) return `${gb.toFixed(gb >= 10 ? 0 : 1)} GB`;
  return `${Math.round(bytes / 1024 ** 2)} MB`;
}
