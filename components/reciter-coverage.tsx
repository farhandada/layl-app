import { AlertCircle } from "lucide-react";
import { SURAH_NAMES } from "@/lib/surahs";
import type { ReciterCoverage } from "@/lib/queries";

/** "Al-Mulk 1–5", "Al-Mulk 3", or "Al-Mulk" for a whole surah. */
function describe(entry: ReciterCoverage["entries"][number]): string {
  const name =
    entry.surahName ??
    (entry.surahNumber ? SURAH_NAMES[entry.surahNumber - 1] : null);

  if (!name) return entry.title;

  const label = entry.surahNumber ? `${entry.surahNumber}. ${name}` : name;
  if (entry.ayahStart === null) return label;
  if (entry.ayahEnd === null || entry.ayahEnd === entry.ayahStart) {
    return `${label} — ayah ${entry.ayahStart}`;
  }
  return `${label} — ayah ${entry.ayahStart}–${entry.ayahEnd}`;
}

const DATE = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
});

/**
 * How much of the Qur'an this reciter has here, as the page's last line.
 *
 * The owner's pick (Nov 30 2026, option 2 of mockups/reciter-page/
 * coverage2.png): one quiet line and a short bar where the list ends, no card
 * and no heading. It was a bordered card with a percent, "11 recitations ·
 * 5 partial" and the import history; a 114-square map, a bar by ayat and a
 * line in the header had all been turned down that morning. FULL SURAH on the
 * rows and the filter chips already say what is whole, so the count is all
 * that is left to say.
 *
 * The untagged warning and the import history are housekeeping, so only the
 * owner gets them, under the line.
 */
export default function ReciterCoverageSection({
  coverage,
  owner = false,
}: {
  coverage: ReciterCoverage;
  owner?: boolean;
}) {
  const { entries, surahsCovered, untaggedCount } = coverage;
  if (entries.length === 0) return null;

  const percent = (surahsCovered / SURAH_NAMES.length) * 100;
  // Newest first reads better, though the record itself is chronological.
  const timeline = [...entries].reverse();

  return (
    <section className="mt-6 text-center" aria-label="Coverage">
      <p className="text-[13px] tabular-nums text-muted">
        <span className="font-semibold text-text">{surahsCovered}</span> of{" "}
        {SURAH_NAMES.length} surahs
      </p>
      <div
        className="mx-auto mt-2.5 h-[3px] w-[120px] overflow-hidden rounded-full bg-surface-2"
        role="progressbar"
        aria-valuenow={surahsCovered}
        aria-valuemin={0}
        aria-valuemax={SURAH_NAMES.length}
        aria-label="Surahs covered"
      >
        {/* One surah of 114 is under a pixel of 120: keep a sliver to see. */}
        <div className="h-full min-w-[3px] rounded-full bg-accent" style={{ width: `${percent}%` }} />
      </div>

      {owner && untaggedCount > 0 && (
        <p className="mt-4 inline-flex items-center gap-1.5 text-xs text-amber-400">
          <AlertCircle size={13} className="shrink-0" />
          {untaggedCount} untagged
        </p>
      )}

      {owner && (
        <details className="group mt-1">
          <summary className="mx-auto flex h-12 w-fit cursor-pointer list-none items-center px-4 text-[13px] text-muted [&::-webkit-details-marker]:hidden">
            <span className="group-open:hidden">Import history</span>
            <span className="hidden group-open:inline">Hide import history</span>
          </summary>

          <ol className="max-h-72 space-y-1.5 overflow-y-auto border-t border-border pt-3 text-left">
            {timeline.map((entry) => (
              <li
                key={entry.trackId}
                className="flex items-baseline justify-between gap-3 text-sm"
              >
                <span className="min-w-0 flex-1 truncate">{describe(entry)}</span>
                <time
                  dateTime={entry.importedAt.toISOString()}
                  className="shrink-0 font-mono text-[11px] text-muted"
                >
                  {DATE.format(entry.importedAt)}
                </time>
              </li>
            ))}
          </ol>
        </details>
      )}
    </section>
  );
}
