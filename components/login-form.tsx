"use client";

import { useState } from "react";
import { forgetCachedPages } from "@/lib/forget-pages";

export default function LoginForm({
  next,
  initialError = null,
}: {
  next: string;
  /** Set when a script-less submit came back refused. */
  initialError?: string | null;
}) {
  const [error, setError] = useState<string | null>(initialError);
  const [pending, setPending] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    // Read from the field itself, not from state kept by onChange. iOS fills
    // a saved password (and the Simulator types) without always firing the
    // input event React listens for, so the dots were in the box, state was
    // still "", and Continue sat disabled with no way to press it.
    const password = String(new FormData(e.currentTarget).get("password") ?? "");
    if (!password) {
      setError("Enter the password first.");
      return;
    }
    setPending(true);
    setError(null);

    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error ?? "Something went wrong");
        setPending(false);
        return;
      }

      // A full load, after dropping the pages this phone kept for whoever
      // was signed in before (lib/forget-pages.ts). It used to be
      // router.replace(next) then router.refresh(): the refresh re-fetched
      // the sign-in page it was leaving and could cancel the navigation, so
      // the password was accepted and the screen stayed on sign-in, empty —
      // seen three times in a row in the iOS Simulator. And a router
      // navigation would have reused screens rendered for the last person.
      await forgetCachedPages();
      window.location.replace(next);
    } catch {
      setError("Network error — is the server running?");
      setPending(false);
    }
  }

  return (
    // method and action are for a submit that happens before the script has
    // loaded — a slow connection and a quick thumb. Without them the browser
    // falls back to GET on this page and puts the password in the address
    // (seen in the dev log as /login?password=…), which then sits in history
    // and server logs. The route takes a form post and redirects.
    <form onSubmit={onSubmit} method="post" action="/api/auth/login" className="space-y-3.5">
      <input type="hidden" name="next" value={next} />
      <input
        type="password"
        name="password"
        placeholder="Password"
        autoFocus
        autoComplete="current-password"
        className="h-14 w-full rounded-2xl border-[1.5px] border-border bg-surface px-5 text-[17px] text-text placeholder:text-muted focus:border-accent focus:outline-none"
      />

      {error && <p className="px-1 text-sm text-red-400">{error}</p>}

      <button
        type="submit"
        disabled={pending}
        className="h-14 w-full rounded-full bg-accent px-4 text-[17px] font-bold text-black transition hover:brightness-110 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40"
      >
        {pending ? "Signing in…" : "Sign in"}
      </button>
    </form>
  );
}
