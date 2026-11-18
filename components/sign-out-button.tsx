"use client";

import { useState } from "react";
import { forgetCachedPages } from "@/lib/forget-pages";

/**
 * Signs out, forgets the pages this phone kept for the person who was signed
 * in, and lands on the sign-in screen with a full load.
 *
 * A full load rather than a router navigation for the same reason the sign-in
 * form does one: the client router keeps rendered screens too, and they were
 * rendered for whoever was signed in before.
 */
export default function SignOutButton({
  className,
  label = "Sign out",
}: {
  className?: string;
  /** "Log out" on the account screen, in Spotify's words there. */
  label?: string;
}) {
  const [pending, setPending] = useState(false);

  async function signOut() {
    setPending(true);
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
    await forgetCachedPages();
    // What this phone remembers for whoever was signed in: the player's
    // queue and position, recent searches and a tester's own history. Left,
    // Switch account handed the owner's queue to the tester, a draft from
    // "Waiting for you" included and playable. Downloads stay: they are files
    // the phone holds, and either account may play them.
    // "listen-history" was a tester's phone-only history before Nov 2026;
    // still cleared so a phone that had one doesn't keep it forever.
    for (const key of ["recitations:player", "recitations:recent-searches", "recitations:listen-history"]) {
      try {
        window.localStorage.removeItem(key);
      } catch {
        // Private browsing: nothing was kept to forget.
      }
    }
    window.location.replace("/login");
  }

  return (
    <button type="button" onClick={signOut} disabled={pending} className={className}>
      {pending ? "Signing out…" : label}
    </button>
  );
}
