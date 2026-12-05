import { AlertCircle } from "lucide-react";
import { SURAH_NAMES } from "@/lib/surahs";
import type { ReciterCoverage } from "@/lib/queries";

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
 * The untagged warning is housekeeping, so only the owner gets it, under the
 * line. The import history that sat under it went too (Dec 5 2026, the
 * owner's call): nobody, owner included, needs it on the page.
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
    </section>
  );
}
