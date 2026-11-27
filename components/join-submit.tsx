"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";

/**
 * The invite page's Get started: a plain submit button, so the form still
 * works before any script has loaded, that answers its press and takes one.
 *
 * It answers the press because what follows is a whole first load of Home on
 * a phone that has never opened Layl: a second or two, longer while the
 * database wakes, with nothing on screen moving but Safari's thin bar
 * (walked in the Simulator, Nov 27 2026). It takes one press because the
 * link works once (app/join/[code]/go spends it) and a second one would be
 * answered "already used"; WebKit was measured ignoring a second press while
 * the first was in flight, so this is a guard, not a fix for a seen failure.
 */
export default function JoinSubmit({ className, children = "Get started" }: { className: string; children?: React.ReactNode }) {
  const [pending, setPending] = useState(false);

  // Back from the next page restores this one from Safari's page cache with
  // the spinner still on; a fresh press has to be possible then.
  useEffect(() => {
    const reset = (e: PageTransitionEvent) => {
      if (e.persisted) setPending(false);
    };
    window.addEventListener("pageshow", reset);
    return () => window.removeEventListener("pageshow", reset);
  }, []);

  return (
    <button
      type="submit"
      aria-busy={pending}
      onClick={(e) => {
        if (pending) e.preventDefault();
        else setPending(true);
      }}
      className={`${className} flex items-center justify-center gap-2 ${pending ? "opacity-80" : ""}`}
    >
      {children}
      {pending && <Loader2 size={18} className="animate-spin" aria-hidden />}
    </button>
  );
}
