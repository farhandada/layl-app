"use client";

import { useEffect, useState } from "react";
import { AvatarChooser } from "@/components/avatar-picker";
import MoonScene from "@/components/moon-scene";
import { useAccountName, useAvatar, useRole } from "@/components/role-provider";
import { defaultColor, formatAvatar } from "@/lib/account-identity";
import { lockScroll } from "@/lib/scroll-lock";

/**
 * A new tester's first open: the sign-in scene with their name on it, then
 * their picture to pick, then Home. The owner's ask, Nov 22 2026: a first
 * open landed straight on Home as if they had always been there, and the
 * picture — "the best part" — was a pencil on the account screen nobody had
 * reason to open.
 *
 * Shown while the account has no picture saved, which is exactly a new
 * account. Done saves one if nothing was tapped, and so does Skip (the
 * default a picture-less account is drawn with anyway), so the server knows
 * it has been seen and it never comes back, on this phone or another. Read
 * from the picture the page was drawn with, so it is in the first paint
 * rather than over it, and held open through step two even though the
 * first tap there gives the account a picture.
 *
 * It costs nothing on any later open. The launch screen held a logo over
 * the app for half a second until Nov 2026 and the owner disliked it; this
 * is once, and it is the welcome, not a wait.
 */
export default function FirstOpen({ welcomed = false }: { welcomed?: boolean }) {
  const role = useRole();
  const name = useAccountName();
  const [avatar] = useAvatar();
  // `welcomed`: they came in by their invite link, whose page is this same
  // welcome with its own Get started (app/join/[code]) — so straight to the
  // picture, rather than the same moon and the same button twice running.
  const [step, setStep] = useState<"welcome" | "picture" | null>(() =>
    role !== "admin" && avatar === null ? (welcomed ? "picture" : "welcome") : null,
  );

  // The marker is for this one arrival: off the address, so a reload or a
  // copy of the address doesn't carry it.
  useEffect(() => {
    if (!welcomed) return;
    const url = new URL(window.location.href);
    url.searchParams.delete("welcomed");
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
  }, [welcomed]);
  const [leaving, setLeaving] = useState(false);
  const open = step !== null && !leaving;

  useEffect(() => {
    if (!open) return;
    return lockScroll();
  }, [open]);

  if (step === null) return null;

  const finish = () => {
    // A picture saved either way: that is what says this has been seen.
    if (avatar === null) {
      void fetch("/api/account/avatar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ avatar: formatAvatar({ kind: "initial", color: defaultColor(role) }) }),
      }).catch(() => {});
    }
    setLeaving(true);
  };
  const first = name?.trim().split(/\s+/)[0];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={step === "picture" ? "Pick your picture" : "Welcome"}
      onTransitionEnd={() => leaving && setStep(null)}
      className={`fixed inset-0 z-[75] flex flex-col overflow-y-auto bg-bg transition-opacity duration-300 ${
        leaving ? "pointer-events-none opacity-0" : "opacity-100"
      }`}
    >
      {step === "welcome" ? (
        <>
          <MoonScene className="h-[52dvh] max-h-[470px] min-h-[200px] shrink-0" />
          <div className="login-copy mx-auto flex w-full max-w-md flex-1 flex-col justify-end px-7 pt-8 pb-[calc(2.5rem+env(safe-area-inset-bottom))]">
            <p className="text-[15px] font-bold tracking-[0.25em] text-accent">LAYL</p>
            <h1 className="mt-3 mb-7 text-[44px] leading-none font-black tracking-[-0.04em]">
              {first ? (
                <>
                  Welcome,
                  <br />
                  {first}.
                </>
              ) : (
                "Welcome."
              )}
            </h1>
            <button
              type="button"
              onClick={() => setStep("picture")}
              className="h-14 w-full rounded-full bg-accent text-base font-semibold text-black transition active:scale-[0.98]"
            >
              Get started
            </button>
          </div>
        </>
      ) : (
        <div className="mx-auto flex w-full max-w-md flex-1 flex-col px-5 pt-[calc(1.5rem+env(safe-area-inset-top))]">
          <p className="text-[15px] font-bold tracking-[0.25em] text-accent">LAYL</p>
          <h1 className="mt-2 mb-5 text-3xl font-black tracking-[-0.03em]">Pick your picture</h1>
          <AvatarChooser previewSize={104} />
          {/* Pinned: the Letter tab's thirty letters pushed Done and Skip
              off the bottom of the screen (seen walking a new tester through
              in the Simulator, Nov 22 2026), and a step with no visible way
              on is a dead end. */}
          <div className="sticky bottom-0 -mx-5 mt-auto bg-bg/95 px-5 pt-4 pb-[calc(1rem+env(safe-area-inset-bottom))] backdrop-blur">
            <button
              type="button"
              onClick={finish}
              className="h-14 w-full rounded-full bg-accent text-base font-semibold text-black transition active:scale-[0.98]"
            >
              Done
            </button>
            <button
              type="button"
              onClick={finish}
              className="mt-1 h-12 w-full text-sm font-semibold text-muted"
            >
              Skip
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
