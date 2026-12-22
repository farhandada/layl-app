"use client";

import { leaveTo } from "@/lib/hold-reload";
import { useState } from "react";
import { LogOut } from "lucide-react";
import BottomSheet, { SheetRow } from "@/components/bottom-sheet";
import { forgetLastPerson } from "@/lib/forget-pages";
import { stopNotifications } from "@/lib/stop-notifications";

/**
 * Signs out, forgets the pages this phone kept for the person who was signed
 * in, and lands on the sign-in screen with a full load.
 *
 * A full load rather than a router navigation for the same reason the sign-in
 * form does one: the client router keeps rendered screens too, and they were
 * rendered for whoever was signed in before.
 *
 * Asked first, in a sheet (Nov 2026). It was one tap, and for a tester that
 * tap ends at a screen asking for a code they may not have to hand — so the
 * sheet says the code, which is the last place it is on screen before it is
 * needed. `code` is the tester's own, as shown; the owner has none and signs
 * back in with the password.
 */
export default function SignOutButton({
  className,
  label = "Sign out",
  code,
}: {
  className?: string;
  /** "Log out" on the account screen, in Spotify's words there. */
  label?: string;
  code?: string | null;
}) {
  const [asking, setAsking] = useState(false);
  const [pending, setPending] = useState(false);

  async function signOut() {
    setPending(true);
    await stopNotifications();
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
    await forgetLastPerson();
    leaveTo("/login");
  }

  return (
    <>
      <button type="button" onClick={() => setAsking(true)} disabled={pending} className={className}>
        {label}
      </button>
      {asking && (
        <BottomSheet title={`${label}?`} busy={pending} onClose={() => setAsking(false)}>
          <SheetRow
            icon={<LogOut size={18} />}
            label={pending ? "Signing out…" : label}
            hint={code ? `Your code to sign back in: ${code}` : "You sign back in with your password."}
            danger
            disabled={pending}
            onClick={signOut}
          />
          <SheetRow label="Cancel" disabled={pending} onClick={() => setAsking(false)} />
        </BottomSheet>
      )}
    </>
  );
}
