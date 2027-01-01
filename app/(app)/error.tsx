"use client";

import { useEffect } from "react";
import Link from "next/link";
import { UpdateWords, useUpdate } from "@/components/update-screen";
import { countPageError } from "@/lib/usage-client";

/**
 * A screen that failed to load — a database cold start that timed out, the
 * server mid-deploy. Next's fallback here is a bare white "Application error"
 * page with nothing to do; this keeps the tab bar and the player, says what
 * happened, and offers the obvious next step. Where an update is the reason it
 * says so instead: after one, the files this page asks for are gone from the
 * server and a second try can't bring them (components/update-screen.tsx).
 */
export default function Error({ error, reset }: { error: Error; reset: () => void }) {
  useEffect(() => {
    console.error(error);
    // React keeps an error a boundary catches from `window`, so until Dec 21
    // 2026 this screen, the one people see, was never among the page errors.
    countPageError(error);
  }, [error]);
  const why = useUpdate(undefined, reset);

  // Blank for the moment the question takes, rather than words that change.
  if (why === null) return <div className="min-h-[60dvh]" />;
  if (why === "updating" || why === "updated") return <UpdateWords why={why} />;

  return (
    <div className="mx-auto flex min-h-[60dvh] max-w-md flex-col items-center justify-center gap-3 px-6 text-center">
      <h1 className="text-2xl font-bold tracking-tight">Couldn&rsquo;t load this</h1>
      <p className="text-sm text-muted">
        It usually works on a second try.
      </p>
      <div className="mt-3 flex gap-3">
        <button
          type="button"
          onClick={reset}
          className="inline-flex min-h-12 items-center rounded-full bg-accent px-7 text-sm font-bold text-black"
        >
          Try again
        </button>
        <Link
          href="/"
          className="inline-flex min-h-12 items-center rounded-full border border-border px-7 text-sm font-semibold"
        >
          Home
        </Link>
      </div>
    </div>
  );
}
