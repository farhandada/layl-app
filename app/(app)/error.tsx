"use client";

import { useEffect } from "react";
import Link from "next/link";

/**
 * A screen that failed to load — a database cold start that timed out, the
 * server mid-deploy. Next's fallback here is a bare white "Application error"
 * page with nothing to do; this keeps the tab bar and the player, says what
 * happened, and offers the obvious next step.
 */
export default function Error({ error, reset }: { error: Error; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="mx-auto flex min-h-[60dvh] max-w-md flex-col items-center justify-center gap-3 px-6 text-center">
      <h1 className="text-2xl font-bold tracking-tight">Couldn&rsquo;t load this</h1>
      <p className="text-sm text-muted">
        Something went wrong on the way. It usually works on a second try.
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
