"use client";

import { useMemo, useState } from "react";
import { Search, X } from "lucide-react";
import ReciterList from "@/components/reciter-list";
import type { ReciterSummary } from "@/lib/types";
import { nameOf, queryTokens, scoreName } from "@/lib/search-match";
import { reciterAlsoKnownAs } from "@/lib/reciter-aliases";

/**
 * First letter to file a reciter under. Names arrive transliterated and often
 * carry diacritics, so fold them before testing: "Ábdul" must land in A, not #.
 */
function initialOf(name: string): string {
  const first = name
    .trim()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .charAt(0)
    .toUpperCase();
  return /[A-Z]/.test(first) ? first : "#";
}

export default function RecitersBrowser({
  reciters,
  followed = [],
}: {
  reciters: ReciterSummary[];
  /** Reciter ids this account follows: a Following card first, unsearched. */
  followed?: string[];
}) {
  const [query, setQuery] = useState("");

  const groups = useMemo(() => {
    // The same matcher as Search (lib/search-match.ts), so "afasy" finds
    // Mishary Alafasi and "abdul basit" finds Abdulbasit here too. This used
    // to be a plain substring test — a second copy of search that had drifted
    // from the first, and missed both.
    const tokens = queryTokens(query);
    const matched = tokens.length
      ? reciters.filter((r) => scoreName(tokens, nameOf(r.name), reciterAlsoKnownAs(r.name).map(nameOf)) > 0)
      : reciters;

    // Map preserves insertion order, and the server already sorted by name,
    // so the sections come out alphabetical without a second sort.
    const byLetter = new Map<string, ReciterSummary[]>();
    for (const reciter of matched) {
      const letter = initialOf(reciter.name);
      const bucket = byLetter.get(letter);
      if (bucket) bucket.push(reciter);
      else byLetter.set(letter, [reciter]);
    }
    const sections = [...byLetter.entries()];
    // Who you follow, first, as its own card; searching shows plain letters,
    // since a match is a match wherever it's filed.
    const mine = tokens.length ? [] : reciters.filter((r) => followed.includes(r.id));
    return mine.length ? [["Following", mine] as [string, ReciterSummary[]], ...sections] : sections;
  }, [reciters, query, followed]);

  const matchCount = groups.reduce((n, [label, list]) => n + (label === "Following" ? 0 : list.length), 0);

  return (
    <>
      {/*
        Sticky so the filter stays reachable however far down the list you are.

        It pins just under the status bar, not at the true top of the screen:
        the strip behind the clock is the layout's to cover (its fade, in
        app/(app)/layout.tsx). Until Nov 2026 this pinned at the very top and
        carried the inset as padding, pulled back up by the same amount so it
        would sit where it was — but the padding has this bar's background,
        and on a phone with a 59px inset it lay over the page's own heading:
        "Reciters" showed its top half and the count under it not at all (the
        owner's screenshot). Pinned, it is where it always was.
      */}
      <div className="sticky top-[env(safe-area-inset-top)] z-10 -mx-4 bg-bg px-4 pt-2 pb-3 md:-mx-8 md:px-8">
        <div className="relative">
          <Search
            size={16}
            className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-muted"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search reciters…"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
            aria-label="Search reciters"
            className="h-12 w-full rounded-full border border-border bg-surface pr-10 pl-10 text-sm outline-none focus:border-accent"
          />
          {query && (
            <button
              onClick={() => setQuery("")}
              aria-label="Clear search"
              className="absolute top-1/2 right-2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full text-muted"
            >
              <X size={16} />
            </button>
          )}
        </div>
      </div>

      {matchCount === 0 ? (
        <p className="px-1 py-8 text-sm text-muted">
          No reciter matched “{query.trim()}”.
        </p>
      ) : (
        groups.map(([letter, list], i) => (
          <section key={letter} className="rec-in mb-5" style={{ animationDelay: `${Math.min(i, 8) * 60}ms` }}>
            <h2 className="mb-2 px-1 text-[13px] font-bold text-muted">{letter}</h2>
            <ReciterList reciters={list} variant="grouped" />
          </section>
        ))
      )}
    </>
  );
}
