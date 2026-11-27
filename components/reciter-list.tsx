import Link from "next/link";
import PrefetchLink from "@/components/prefetch-link";
import { ChevronRight } from "lucide-react";
import ReciterAvatar from "@/components/reciter-avatar";
import type { ReciterSummary } from "@/lib/types";

export default function ReciterList({
  reciters,
  variant = "list",
  onSelect,
}: {
  reciters: ReciterSummary[];
  /**
   * Told which reciter a tap opened, for a caller that records presses — see
   * onPlay in components/track-list.tsx. Navigation happens either way.
   *
   * Only a client component can pass this, and the handlers below are built as
   * `onSelect && (() => …)` rather than `() => onSelect?.(…)` for that reason:
   * the second shape is a function whether or not anyone supplied one, and
   * this list is rendered from a server component on both home and /reciters.
   * A function reaching a client component — `Link` — from there is not a
   * warning but a thrown error ("Event handlers cannot be passed to Client
   * Component props"), which fails the server render of the whole page. What
   * it looks like from the phone is the app opening on "This page couldn't
   * load", or at best drawing nothing until the JavaScript has arrived and
   * re-rendered the screen the server was supposed to have sent.
   */
  onSelect?: (reciter: ReciterSummary) => void;
  // "list": one reciter per row — the artist-library pattern in Spotify and
  //   Apple Music. A 44px avatar shows enough of a face to recognise, and a
  //   row is ~64px against the ~200px a grid tile cost, so a dozen reciters
  //   fit in a screen instead of three.
  // "row": a horizontally-scrolling strip of avatars, for ranked shortlists
  //   where extra entries shouldn't cost vertical space.
  // "card": a grid of large avatars. Only for a short, capped set meant to be
  //   looked at rather than scanned for a name — the home page's opening
  //   picker, not a library listing.
  // "grouped": the list as one rounded card, rows divided inside it, the way
  //   iOS Settings groups a section (X, the owner's pick for /reciters, Nov 23
  //   2026, after the flat list "just looks like a contact list").
  // "faces": the card grid with the cell's padding given to the face and no
  //   recitation count — Home's Popular in Layl (the owner's pick, Nov 26
  //   2026). Nearly every reciter's count is the same 114, so it said nothing.
  variant?: "list" | "row" | "card" | "grouped" | "faces";
}) {
  if (reciters.length === 0) {
    return (
      <p className="px-1 py-8 text-sm text-muted">
        No reciters yet — add one from the{" "}
        <Link href="/admin" className="text-accent underline">
          Add
        </Link>{" "}
        tab, or run the seed script.
      </p>
    );
  }

  if (variant === "row") {
    return (
      // Scroll padding matching the inset, for the reason in
      // continue-listening.tsx: without it the mandatory snap pulls the first
      // avatar flush to the edge of the screen on load.
      <ul className="-mx-4 flex snap-x snap-mandatory scroll-px-4 gap-4 overflow-x-auto px-4 pb-2 md:-mx-8 md:scroll-px-8 md:px-8">
        {reciters.map((reciter) => (
          <li key={reciter.id} className="w-20 shrink-0 snap-start">
            <PrefetchLink
              href={`/reciter/${reciter.id}`}
              onClick={onSelect && (() => onSelect(reciter))}
              className="group flex flex-col items-center gap-1.5"
            >
              <ReciterAvatar
                name={reciter.name}
                src={reciter.photoUrl}
                className="aspect-square w-20 rounded-full shadow-lg"
              />
              <p className="w-full truncate text-center text-xs font-medium">
                {reciter.name}
              </p>
            </PrefetchLink>
          </li>
        ))}
      </ul>
    );
  }

  if (variant === "faces") {
    return (
      <ul className="grid grid-cols-3 gap-x-3.5 gap-y-[18px] sm:grid-cols-4 lg:grid-cols-6">
        {reciters.map((reciter) => (
          <li key={reciter.id}>
            <PrefetchLink
              href={`/reciter/${reciter.id}`}
              onClick={onSelect && (() => onSelect(reciter))}
              className="flex flex-col items-center transition active:opacity-70"
            >
              <ReciterAvatar
                name={reciter.name}
                src={reciter.photoUrl}
                className="aspect-square w-full rounded-full text-2xl shadow-lg"
              />
              {/* Two lines, for the reason given on the card grid below. */}
              <p className="mt-2 line-clamp-2 w-full text-center text-[13.5px] leading-tight font-medium break-words">
                {reciter.name}
              </p>
            </PrefetchLink>
          </li>
        ))}
      </ul>
    );
  }

  if (variant === "card") {
    return (
      // Three across on a phone rather than two: at two, six reciters ran to
      // three rows of near-half-screen avatars and pushed everything below
      // them off the page. Three still shows a face large enough to
      // recognise, which is the whole point of cards over a list, while
      // costing two rows instead of three.
      <ul className="grid grid-cols-3 gap-x-3 gap-y-5 sm:grid-cols-4 lg:grid-cols-6">
        {reciters.map((reciter) => (
          <li key={reciter.id}>
            <PrefetchLink
              href={`/reciter/${reciter.id}`}
              onClick={onSelect && (() => onSelect(reciter))}
              className="flex flex-col items-center gap-3 rounded-xl p-3 transition hover:bg-surface-2/50"
            >
              <ReciterAvatar
                name={reciter.name}
                src={reciter.photoUrl}
                className="aspect-square w-full rounded-full shadow-lg"
              />
              <div className="w-full text-center">
                {/* Two lines, not one with an ellipsis: at three across,
                    "Mohammed Siddiq Al-Minshawi" came out "Mohammed …", and
                    a first name is exactly the part that doesn't tell
                    reciters apart. */}
                <p className="line-clamp-2 text-sm leading-tight font-medium break-words">{reciter.name}</p>
                <p className="mt-0.5 text-xs text-muted">
                  {reciter.trackCount}{" "}
                  {reciter.trackCount === 1 ? "recitation" : "recitations"}
                </p>
              </div>
            </PrefetchLink>
          </li>
        ))}
      </ul>
    );
  }

  const grouped = variant === "grouped";
  return (
    <ul className={grouped ? "divide-y divide-border/50 overflow-hidden rounded-2xl bg-surface" : "divide-y divide-border/60"}>
      {reciters.map((reciter) => (
        <li key={reciter.id}>
          <PrefetchLink
            href={`/reciter/${reciter.id}`}
            onClick={onSelect && (() => onSelect(reciter))}
            className={
              grouped
                ? "flex min-h-[60px] items-center gap-3 px-3.5 py-2 transition active:bg-surface-2"
                : "flex items-center gap-3 rounded-lg px-2 py-2.5 transition hover:bg-surface-2/40"
            }
          >
            <ReciterAvatar
              name={reciter.name}
              src={reciter.photoUrl}
              className="aspect-square w-11 shrink-0 rounded-full"
            />

            <div className="min-w-0 flex-1">
              <p className={`truncate font-medium ${grouped ? "text-[15px] font-semibold" : "text-sm"}`}>{reciter.name}</p>
              <p className="truncate text-xs text-muted">
                {reciter.trackCount}{" "}
                {reciter.trackCount === 1 ? "recitation" : "recitations"}
              </p>
            </div>

            <ChevronRight size={16} className="shrink-0 text-muted" />
          </PrefetchLink>
        </li>
      ))}
    </ul>
  );
}
