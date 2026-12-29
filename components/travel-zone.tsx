"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import PhoneAlert from "@/components/phone-alert";
import { useAccountId } from "@/components/role-provider";
import { useToast } from "@/components/toast-provider";
import { cityOf } from "@/lib/cities";
import { settledZone } from "@/lib/day-zone";
import { toldOfPolicy } from "@/lib/usage-client";
import { forgetOtherDayZone, keepDayZone, sendZone } from "@/lib/day-zone-client";

/** The zone this phone last had settled, for this account: what makes it once a trip. */
const settledKey = (accountId: string) => `layl:zone-settled:${accountId}`;
/** Back in the app sooner than this, in the same zone, there is nothing new to hear. */
const AGAIN_AFTER_MS = 30 * 60_000;
/** Once the screen has settled, and never over a sheet (components/policy-note.tsx). */
const ASK_AFTER_MS = 1200;

function phoneZone(): string | null {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || null;
  } catch {
    return null;
  }
}

/**
 * Tells the server where the phone is as the app opens and on each return,
 * and, once a trip, asks which zone the day should end in (the owner's
 * picks, Dec 29 2026; mockups/time-zone; lib/day-zone.ts has the rules).
 * Until it is answered the day stays where it was.
 */
export default function TravelZone() {
  const accountId = useAccountId();
  const toast = useToast();
  const [ask, setAsk] = useState<{ home: string; phone: string; leaving: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const last = useRef({ phone: "", at: 0 });

  const settle = useCallback(
    (phone: string) => {
      try {
        localStorage.setItem(settledKey(accountId), phone);
      } catch {
        // Private browsing: it may be asked once more.
      }
    },
    [accountId],
  );

  useEffect(() => {
    forgetOtherDayZone(accountId);
    let gone = false;
    let waiting = 0;
    let untold = 0;
    const open = () => {
      if (document.visibilityState !== "visible") return;
      // Nothing is kept until this phone has been told the policy changed
      // (components/policy-note.tsx).
      window.clearTimeout(untold);
      if (!toldOfPolicy()) {
        untold = window.setTimeout(open, ASK_AFTER_MS);
        return;
      }
      const phone = phoneZone();
      if (!phone || (last.current.phone === phone && Date.now() - last.current.at < AGAIN_AFTER_MS)) return;
      last.current = { phone, at: Date.now() };
      let settled: string | null = null;
      try {
        settled = localStorage.getItem(settledKey(accountId));
      } catch {}
      sendZone({ phone, settled })
        .then(({ zone, ask: asked }) => {
          if (gone) return;
          keepDayZone(accountId, zone);
          window.clearInterval(waiting);
          const home = settledZone(zone);
          if (!asked || !home) return settle(phone);
          waiting = window.setInterval(() => {
            if (document.hidden || document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
            window.clearInterval(waiting);
            setAsk({ home: zone.city ?? cityOf(home), phone, leaving: false });
          }, ASK_AFTER_MS);
        })
        .catch(() => {
          // No signal: asked again on the next return.
          last.current = { phone: "", at: 0 };
        });
    };
    open();
    document.addEventListener("visibilitychange", open);
    return () => {
      gone = true;
      window.clearTimeout(untold);
      window.clearInterval(waiting);
      last.current = { phone: "", at: 0 };
      document.removeEventListener("visibilitychange", open);
    };
  }, [accountId, settle]);

  function answer(phone: string, choose: { keep: true } | { phone: string }) {
    if (busy) return;
    setBusy(true);
    sendZone({ choose })
      .then(({ zone }) => {
        keepDayZone(accountId, zone);
        settle(phone);
        if (zone.next) toast(`${cityOf(zone.next)} time starting tomorrow`);
        setAsk((a) => a && { ...a, leaving: true });
        setTimeout(() => setAsk(null), 180);
      })
      .catch(() => toast("Couldn't save. Try again.", { failed: true }))
      .finally(() => setBusy(false));
  }

  if (!ask) return null;
  const here = cityOf(ask.phone);
  return (
    <PhoneAlert
      title={`Keep ${ask.home} time?`}
      line={`Your phone is on ${here} time.\nSwitching starts tomorrow.`}
      other={{ label: `Use ${here}`, onPick: () => answer(ask.phone, { phone: ask.phone }) }}
      main={{ label: `Keep ${ask.home}`, onPick: () => answer(ask.phone, { keep: true }) }}
      leaving={ask.leaving}
      busy={busy}
    />
  );
}
