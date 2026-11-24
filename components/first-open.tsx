"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Plus } from "lucide-react";
import { AvatarChooser, useAvatarDraft } from "@/components/avatar-picker";
import FirstOpenTour, { StepBack } from "@/components/first-open-tour";
import NightSky from "@/components/night-sky";
import ReciterAvatar from "@/components/reciter-avatar";
import { useAccountName, useAvatar, useRole } from "@/components/role-provider";
import { defaultColor, formatAvatar } from "@/lib/account-identity";
import { followPending, forget } from "@/lib/clip-audio";
import { writeFollow } from "@/lib/follow-state";
import { lockScroll } from "@/lib/scroll-lock";
import type { ReciterSuggestion } from "@/lib/types";

/** A reciter to follow, with how many recitations of theirs are here. */
type PickableReciter = ReciterSuggestion & { trackCount?: number };

type Step = "welcome" | "tour" | "picture" | "reciters";

/**
 * A new tester's first open: the sign-in scene with their name on it, what
 * the app holds, their picture, the reciters they like, then Home. The
 * owner's asks, Nov 22 2026: first the picture — "the best part", a pencil on
 * the account screen nobody had reason to open — and then "as soon as they
 * click the link … a whole tutorial", the way these apps do it.
 *
 * How these apps do it is short, full-screen and mostly *about you*, not a
 * tour of buttons: Spotify asks which artists you like and builds Home from
 * them; Apple's first launch is one screen of three or four things with an
 * icon each and Continue. So: one such screen ("What's here", the four things
 * a tester would otherwise find by accident or not at all — the streak,
 * Discover, follow-along, and where to tell the owner things, which is the
 * point of a test round), then the picture, then reciters to follow, which
 * fills Discover's Following tab and leans For you their way. Not coach marks
 * pointing at the real screen: they hang on positions that move with every
 * screen size and every Home that has more or less on it.
 *
 * Shown while the account has no picture saved, which is exactly a new
 * account. Leaving the picture step saves one if nothing was tapped (the
 * default a picture-less account is drawn with anyway), so the server knows
 * it has been seen and it never comes back, on this phone or another. Read
 * from the picture the page was drawn with, so it is in the first paint
 * rather than over it.
 *
 * It costs nothing on any later open. The launch screen held a logo over
 * the app for half a second until Nov 2026 and the owner disliked it; this
 * is once, and it is the welcome, not a wait.
 */
export default function FirstOpen({
  welcomed = false,
  reciters = [],
}: {
  welcomed?: boolean;
  /** Most played by everyone, for the last step; none skips it. */
  reciters?: PickableReciter[];
}) {
  const role = useRole();
  const name = useAccountName();
  const [avatar] = useAvatar();
  // `welcomed`: they came in by their invite link, whose page is this same
  // welcome with its own Get started (app/join/[code]) — so on to the next
  // step, rather than the same moon and the same button twice running.
  const [step, setStep] = useState<Step | null>(() =>
    role !== "admin" && avatar === null ? (welcomed ? "tour" : "welcome") : null,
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
  // Back from the picture lands on the tour's last page, not its first.
  const [tourAtEnd, setTourAtEnd] = useState(false);
  const open = step !== null && !leaving;

  useEffect(() => {
    if (!open) return;
    return lockScroll();
  }, [open]);

  if (step === null) return null;

  // The picture step's own: Done keeps what was picked (the default, if
  // nothing was), Skip the default. Either way the account now has a
  // picture, which is what says all of this has been seen.
  const nextAfterPicture = () => {
    if (reciters.length > 0) setStep("reciters");
    else setLeaving(true);
  };
  const first = name?.trim().split(/\s+/)[0];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={LABELS[step]}
      onTransitionEnd={() => leaving && setStep(null)}
      className={`fixed inset-0 z-[75] flex flex-col overflow-y-auto bg-bg transition-opacity duration-300 ${
        leaving ? "pointer-events-none opacity-0" : "opacity-100"
      }`}
    >
      {step === "welcome" ? (
        <>
          {/* The sky fills everything above the words and button (no band of
              flat black under the water); they sit on the water's fade. */}
          <NightSky className="flex-1" />
          <div className="login-copy relative mx-auto -mt-10 flex w-full max-w-md flex-col px-7 pb-[calc(2.5rem+env(safe-area-inset-bottom))]">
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
            <PrimaryButton onClick={() => setStep("tour")}>Get started</PrimaryButton>
          </div>
        </>
      ) : step === "tour" ? (
        <FirstOpenTour
          key={tourAtEnd ? "end" : "start"}
          startAtEnd={tourAtEnd}
          onDone={() => setStep("picture")}
          // Arriving by invite link skipped the welcome: nothing before the tour.
          onBack={welcomed ? undefined : () => setStep("welcome")}
        />
      ) : step === "picture" ? (
        <PictureStep
          onNext={nextAfterPicture}
          onBack={() => {
            setTourAtEnd(true);
            setStep("tour");
          }}
        />
      ) : (
        <PickReciters reciters={reciters} onDone={() => setLeaving(true)} onBack={() => setStep("picture")} />
      )}
    </div>
  );
}

const LABELS: Record<Step, string> = {
  welcome: "Welcome",
  tour: "What's here",
  picture: "Pick your picture",
  reciters: "Pick reciters",
};

/**
 * The picture, as the account screen's sheet offers it but kept on Done
 * rather than Save, since this is a step and not a sheet to back out of.
 */
function PictureStep({ onNext, onBack }: { onNext: () => void; onBack: () => void }) {
  const role = useRole();
  const { draft, setDraft, save } = useAvatarDraft();
  return (
    <StepFrame
      title="Pick your picture"
      onBack={onBack}
      footer={
        <Footer
          done="Done"
          onDone={() => {
            void save();
            onNext();
          }}
          onSkip={() => {
            // The default a picture-less account is drawn with anyway.
            void fetch("/api/account/avatar", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ avatar: formatAvatar({ kind: "initial", color: defaultColor(role) }) }),
            }).catch(() => {});
            onNext();
          }}
        />
      }
    >
      <AvatarChooser value={draft} onChange={setDraft} previewSize={104} />
    </StepFrame>
  );
}

/**
 * Reciters to follow, as Spotify asks for artists: faces to tap, nothing
 * required. A follow here is the same as anywhere (`writeFollow`), so
 * Library's Follow buttons agree with it, and Discover's Following tab is
 * dropped to be fetched again once the writes have landed — its first page
 * may have been fetched before any of them, when the app opened.
 */
function PickReciters({
  reciters,
  onDone,
  onBack,
}: {
  reciters: PickableReciter[];
  onDone: () => void;
  onBack: () => void;
}) {
  const [picked, setPicked] = useState<Set<string>>(() => new Set());
  const [writes, setWrites] = useState<Promise<unknown>[]>([]);
  const router = useRouter();

  const toggle = (id: string) => {
    const on = !picked.has(id);
    setPicked((was) => {
      const next = new Set(was);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
    const write = writeFollow(id, on, () =>
      setPicked((was) => {
        const next = new Set(was);
        if (on) next.delete(id);
        else next.add(id);
        return next;
      }),
    );
    setWrites((w) => [...w, write]);
  };

  const done = () => {
    if (writes.length > 0) {
      const landed = Promise.all(writes);
      forget("following");
      followPending(landed);
      // Home was drawn before any of these: drawn again once they're in, so
      // its welcome card plays one of the reciters just picked
      // (getWelcomeTracks). Once, here, never per navigation.
      void landed.then(() => router.refresh());
    }
    onDone();
  };

  // Faces to tap, floating, the owner's pick (L, Nov 23 2026) over the rows
  // with a Follow each (E) that came before. The grid of faces turned down
  // earlier (D) "isn't intuitive": nothing said a face could be tapped. So
  // each one here wears a + until tapped and a tick after, says its name,
  // and the title says to tap. The reciters are the most listened to by
  // everyone (getPopularReciters), most first, and the most listened to gets
  // the biggest bubble, so the screen follows what people actually play.
  const shown = reciters.slice(0, BUBBLES.length);
  return (
    <StepFrame
      title="Tap the reciters you like"
      subtitle="Change it any time."
      onBack={onBack}
      footer={
        <>
          <PrimaryButton onClick={done}>Continue</PrimaryButton>
          <p aria-live="polite" className="mt-2 h-4 text-center text-xs text-muted">
            {picked.size > 0 ? `Following ${picked.size}` : ""}
          </p>
        </>
      }
    >
      <div className="@container w-full">
        <ul className="relative mx-auto" style={{ width: cq(FIELD_WIDTH), height: cq(FIELD_HEIGHT) }}>
          {shown.map((r, i) => {
            const on = picked.has(r.id);
            const b = BUBBLES[i];
            return (
              <li
                key={r.id}
                className="pick-in absolute flex justify-center"
                style={{ left: cq(b.x - 10), top: cq(b.y), width: cq(b.size + 20), animationDelay: `${250 + i * 80}ms` }}
              >
                <span className="pick-float block" style={{ animationDuration: `${3.2 + (i % 4) * 0.55}s`, animationDelay: `-${i * 0.7}s` }}>
                  <button
                    type="button"
                    onClick={() => toggle(r.id)}
                    aria-pressed={on}
                    aria-label={`${on ? "Following" : "Follow"} ${r.name}`}
                    className="flex flex-col items-center gap-2"
                  >
                    <span
                      className={`relative block rounded-full transition-[transform,filter] duration-300 ${
                        on ? "pick-ring scale-110" : "saturate-[.85]"
                      }`}
                      style={{ width: cq(b.size), height: cq(b.size) }}
                    >
                      <ReciterAvatar name={r.name} src={r.photoUrl} className="size-full rounded-full" />
                      <span
                        className={`absolute -right-0.5 -bottom-0.5 flex size-[26px] items-center justify-center rounded-full border-2 border-bg ${
                          on ? "pick-badge bg-accent text-black" : "bg-surface-2 text-text"
                        }`}
                      >
                        {on ? <Check size={13} strokeWidth={3} /> : <Plus size={13} strokeWidth={2.6} />}
                      </span>
                    </span>
                    <span
                      className={`line-clamp-2 text-center text-xs leading-tight font-semibold transition-colors ${on ? "text-accent" : "text-text/85"}`}
                    >
                      {/* A non-breaking hyphen: "Al-" alone at a line's end read as a typo. */}
                      {r.name.replace(/-/g, "\u2011")}
                    </span>
                  </button>
                </span>
              </li>
            );
          })}
        </ul>
      </div>
    </StepFrame>
  );
}

/**
 * Where the faces float, in units of a 350-wide field, biggest first: the
 * most listened-to reciter gets the first. Placed by hand from the mock-up
 * so no two touch and every name has room under its face; scaled to the
 * screen's width (container units), so a narrower phone gets the same picture
 * smaller rather than a different one.
 */
const BUBBLES = [
  { x: 126, y: 0, size: 104 },
  { x: 50, y: 146, size: 96 },
  { x: 14, y: 14, size: 92 },
  { x: 6, y: 282, size: 88 },
  { x: 258, y: 22, size: 84 },
  { x: 254, y: 276, size: 84 },
  { x: 204, y: 156, size: 80 },
  { x: 140, y: 292, size: 76 },
];
const FIELD_WIDTH = 350;
const FIELD_HEIGHT = 410;

/**
 * A length in the field's units. The field takes the screen's width, or as
 * much height as is left between the title and Continue (about 330px of the
 * screen is theirs), whichever runs out first: at full width the bottom row
 * went under Continue in Safari, whose bars take a slice of the height.
 */
function cq(units: number): string {
  return `calc(${units} * min(100cqw / ${FIELD_WIDTH}, (100dvh - 330px) / ${FIELD_HEIGHT}))`;
}

/** A step below the welcome: the wordmark, a title, its body, and a pinned footer. */
function StepFrame({
  title,
  subtitle,
  onBack,
  footer,
  children,
}: {
  title: string;
  subtitle?: string;
  onBack?: () => void;
  footer: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="mx-auto flex w-full max-w-md flex-1 flex-col px-5 pt-[calc(1.5rem+env(safe-area-inset-top))]">
      <StepBack onBack={onBack} />
      <h1 className={`mt-2 text-3xl font-black tracking-[-0.03em] ${subtitle ? "mb-2" : "mb-5"}`}>{title}</h1>
      {subtitle && <p className="mb-4 text-[15px] leading-snug text-muted">{subtitle}</p>}
      {children}
      {/* Pinned: the Letter tab's thirty letters pushed Done and Skip off the
          bottom of the screen (seen walking a new tester through in the
          Simulator, Nov 22 2026), and a step with no visible way on is a
          dead end. */}
      <div className="sticky bottom-0 -mx-5 mt-auto bg-bg/95 px-5 pt-4 pb-[calc(1rem+env(safe-area-inset-bottom))] backdrop-blur">
        {footer}
      </div>
    </div>
  );
}

/** Done (or nothing yet to be done) over Skip. */
function Footer({ done, onDone, onSkip }: { done: string | null; onDone: () => void; onSkip: () => void }) {
  return (
    <>
      <PrimaryButton onClick={onDone} disabled={done === null}>
        {done ?? "Done"}
      </PrimaryButton>
      <button type="button" onClick={onSkip} className="mt-1 h-12 w-full text-sm font-semibold text-muted">
        Skip
      </button>
    </>
  );
}

function PrimaryButton({
  onClick,
  disabled = false,
  children,
}: {
  onClick: () => void;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="h-14 w-full rounded-full bg-accent text-base font-semibold text-black transition active:scale-[0.98] disabled:opacity-40"
    >
      {children}
    </button>
  );
}
