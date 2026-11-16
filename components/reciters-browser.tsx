"use client";

import { useMemo, useState } from "react";
import { Search, X } from "lucide-react";
import ReciterList from "@/components/reciter-list";
import type { ReciterSummary } from "@/lib/types";
import { nameOf, queryTokens, scoreName } from "@/lib/search-match";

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
}: {
  reciters: ReciterSummary[];
}) {
  const [query, setQuery] = useState("");

  const groups = useMemo(() => {
    // The same matcher as Search (lib/search-match.ts), so "afasy" finds
    // Mishary Alafasi and "abdul basit" finds Abdulbasit here too. This used
    // to be a plain substring test — a second copy of search that had drifted
    // from the first, and missed both.
    const tokens = queryTokens(query);
    const matched = tokens.length
      ? reciters.filter((r) => scoreName(tokens, nameOf(r.name)) > 0)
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
    return [...byLetter.entries()];
  }, [reciters, query]);

  const matchCount = groups.reduce((n, [, list]) => n + list.length, 0);

  return (
    <>
      {/*
        Sticky so the filter stays reachable however far down the list you are.

        It sticks to the true top of the screen, which on an iPhone is behind
        the clock — so it carries the status-bar inset as padding and is pulled
        back up by the same amount, leaving it exactly where it was on an
        unscrolled page while its background covers the strip once it pins.
      */}
      <div className="sticky top-0 z-10 -mx-4 mt-[calc(-1*env(safe-area-inset-top))] bg-bg px-4 pt-[calc(0.5rem+env(safe-area-inset-top))] pb-3 md:-mx-8 md:px-8">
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
        groups.map(([letter, list]) => (
          <section key={letter} className="mb-4">
            <h2 className="mb-1 px-2 text-xs font-semibold tracking-widest text-muted">
              {letter}
            </h2>
            <ReciterList reciters={list} />
          </section>
        ))
      )}
    </>
  );
}
