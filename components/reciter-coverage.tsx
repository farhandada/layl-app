import { AlertCircle, BookOpen } from "lucide-react";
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

export default function ReciterCoverageSection({
  coverage,
}: {
  coverage: ReciterCoverage;
}) {
  const { entries, surahsCovered, partialCount, untaggedCount } = coverage;
  if (entries.length === 0) return null;

  const percent = Math.round((surahsCovered / SURAH_NAMES.length) * 100);
  // Newest first reads better, though the record itself is chronological.
  const timeline = [...entries].reverse();

  return (
    <section className="mt-10">
      <h2 className="mb-3 flex items-center gap-2 text-lg font-semibold">
        <BookOpen size={18} className="text-muted" />
        Coverage
      </h2>

      <div className="rounded-xl border border-border bg-surface p-4">
        <div className="flex items-baseline justify-between gap-3">
          <p className="text-sm">
            <span className="text-2xl font-semibold">{surahsCovered}</span>
            <span className="text-muted"> / {SURAH_NAMES.length} surahs</span>
          </p>
          <p className="text-sm text-muted">{percent}%</p>
        </div>

        <div
          className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-surface-2"
          role="progressbar"
          aria-valuenow={surahsCovered}
          aria-valuemin={0}
          aria-valuemax={SURAH_NAMES.length}
          aria-label="Surahs covered"
        >
          <div className="h-full bg-accent" style={{ width: `${percent}%` }} />
        </div>

        <p className="mt-3 text-xs text-muted">
          {entries.length} {entries.length === 1 ? "recitation" : "recitations"}
          {partialCount > 0 && ` · ${partialCount} partial`}
        </p>

        {untaggedCount > 0 && (
          <p className="mt-2 flex items-start gap-1.5 text-xs text-amber-400">
            <AlertCircle size={13} className="mt-0.5 shrink-0" />
            {untaggedCount} {untaggedCount === 1 ? "recitation has" : "recitations have"}{" "}
            no surah tagged yet.
          </p>
        )}

        <details className="group mt-3">
          <summary className="cursor-pointer list-none text-sm text-muted transition hover:text-text">
            <span className="group-open:hidden">Show import history →</span>
            <span className="hidden group-open:inline">Hide import history</span>
          </summary>

          <ol className="mt-3 max-h-72 space-y-1.5 overflow-y-auto border-t border-border pt-3">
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
      </div>
    </section>
  );
}
