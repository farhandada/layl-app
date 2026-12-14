"use client";

import { countUsage } from "@/lib/usage-client";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { Check, Copy, Plus } from "lucide-react";
import { useAvatarDraft } from "@/components/avatar-picker";
import { anyOn, useNotifications, type NotifyPrefs } from "@/components/daily-reminder";
import { PictureChoices } from "@/components/first-open-picture";
import { GLASS, SkyBackdrop } from "@/components/first-open-sky";
import FirstOpenTour, { StepBack } from "@/components/first-open-tour";
import InstallStepList, { AndroidInstallStepList } from "@/components/install-steps";
import InstallWalk, { StartHere } from "@/components/install-walk";
import { ReminderTime } from "@/components/notifications-settings";
import Switch from "@/components/switch";
import { useToast } from "@/components/toast-provider";
import NightSky from "@/components/night-sky";
import ReciterAvatar from "@/components/reciter-avatar";
import { useAccountName, useAvatar, useRole } from "@/components/role-provider";
import { defaultColor, formatAvatar } from "@/lib/account-identity";
import { followPending, forget } from "@/lib/clip-audio";
import { writeFollow } from "@/lib/follow-state";
import { tapHaptic } from "@/lib/haptic";
import { REMIND_AT_PRESETS } from "@/lib/push-rules";
import { canPromptInstall, isAndroid, isStandalone, promptInstall, subscribeInstall } from "@/lib/install-prompt";
import { inAppBrowser, safariLikeRecording } from "@/lib/install-walk";
import { lockScroll } from "@/lib/scroll-lock";
import type { ReciterSuggestion } from "@/lib/types";

/** A reciter to follow, with how many recitations of theirs are here. */
type PickableReciter = ReciterSuggestion & { trackCount?: number };

type Step = "welcome" | "install" | "tour" | "picture" | "reciters" | "setup";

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
  code = null,
}: {
  welcomed?: boolean;
  /** Most played by everyone, for the reciters step; none skips it. */
  reciters?: PickableReciter[];
  /** The tester's own sign-in code, for the Home Screen app (last step). */
  code?: string | null;
}) {
  const role = useRole();
  const [avatar] = useAvatar();
  // `welcomed`: they came in by their invite link, whose page is this same
  // welcome with its own Get started (app/join/[code]) — so on to the next
  // step, rather than the same moon and the same button twice running.
  // Decided once: the picture saved partway through must not end it.
  const [first] = useState<Step | null>(() =>
    role !== "admin" && avatar === null ? (welcomed ? "tour" : "welcome") : null,
  );
  // Mounted only for an account that will see it, so every later open of
  // Home asks nothing of the notifications endpoint.
  const homeScreenApp = useSyncExternalStore(noSubscribe, isStandalone, () => false);
  if (first === null) return role !== "admin" && homeScreenApp ? <RemindersOnce /> : null;
  return <Flow first={first} welcomed={welcomed} reciters={reciters} code={code} />;
}

const noSubscribe = () => () => {};
const REMINDERS_ASKED = "layl:reminders-asked";

/**
 * Where first-open is running, which decides where it starts (the owner,
 * Dec 9 2026: Add to Home Screen "much earlier … at the beginning", for
 * someone who "doesn't know anything … or even how to put stuff on home
 * screen"):
 *  - "safari": an iPhone Safari tab, where the step-by-step plays. Add to
 *    Home Screen comes first, straight after Get started, and the rest is
 *    done in the app. The app keeps its own sign-in and storage, so what was
 *    done in Safari before it stayed behind there, and its reminders (which
 *    only the app can send) had to be asked for separately (RemindersOnce).
 *  - "app": the Home Screen app. The welcome was Safari's; after the code,
 *    straight into the tour, ending on Notifications.
 *  - "other": Android, an app's own browser, a computer. As before.
 * Known only in the browser: null on the server and in hydration's first
 * render, which draws the sky alone for that one render.
 */
type Place = "safari" | "app" | "other";
function placeNow(): Place {
  if (isStandalone()) return "app";
  return safariLikeRecording(navigator.userAgent) ? "safari" : "other";
}
const noPlace = () => null;

/**
 * The reminders step, once, in the Home Screen app. The welcome runs in
 * Safari, where an invite opens, and ends on Add to Home Screen; it is over
 * once a picture is picked, so the Home Screen app, the one place iOS sends
 * notifications, never offered the streak's reminder (walked in the
 * Simulator from a fresh invite to the Home Screen app, Dec 8 2026). The
 * same step as first-open's last, shown only while push is available and
 * nothing is on, and asked once per phone.
 */
function RemindersOnce() {
  const notifications = useNotifications();
  const [asked, setAsked] = useState(() => {
    try {
      return localStorage.getItem(REMINDERS_ASKED) === "1";
    } catch {
      return true;
    }
  });
  const [leaving, setLeaving] = useState(false);
  const { state, subscribed } = notifications;
  const wanted = state.kind === "ready" && !(subscribed && state.prefs.remindAt !== null);
  const open = !asked && wanted;
  useEffect(() => {
    if (!open) return;
    return lockScroll();
  }, [open]);
  if (!open) return null;
  const done = () => {
    try {
      localStorage.setItem(REMINDERS_ASKED, "1");
    } catch {}
    setLeaving(true);
  };
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={LABELS.setup}
      onTransitionEnd={(e) => e.target === e.currentTarget && leaving && setAsked(true)}
      className={`fixed inset-0 z-[75] overflow-hidden bg-bg transition-opacity duration-500 ease-out ${
        leaving ? "pointer-events-none opacity-0" : "opacity-100"
      }`}
    >
      <SkyBackdrop />
      <div className="absolute inset-0 flex flex-col overflow-x-hidden overflow-y-auto">
        <SetupStep notifications={notifications} code={null} onDone={done} />
      </div>
    </div>
  );
}

function Flow({
  first: firstStep,
  welcomed,
  reciters: recitersNow,
  code: codeNow,
}: {
  first: Step;
  welcomed: boolean;
  reciters: PickableReciter[];
  code: string | null;
}) {
  const name = useAccountName();
  // As they were when the flow began. Home is drawn again once the picked
  // reciters land (PickReciters), by which time the account has a picture,
  // so Home no longer fetches these and hands down nothing: the Home Screen
  // step then showed no code to sign in with, for anyone who had followed
  // a reciter (seen walking a new tester through, Nov 26 2026).
  const [reciters] = useState(recitersNow);
  const [code] = useState(codeNow);
  const place = useSyncExternalStore(noSubscribe, placeNow, noPlace);
  // Where this phone starts (`Place`); undefined until a step is taken.
  const [chosen, setStep] = useState<Step | null | undefined>(undefined);
  const start: Step =
    place === "safari" ? (firstStep === "welcome" ? "welcome" : "install") : place === "app" ? "tour" : firstStep;
  // Undefined only before the browser has said where it is: the sky alone.
  const step = chosen === undefined ? (place === null ? undefined : start) : chosen;
  // Each step counted as it shows, and the end once reached, for everyone
  // at once (lib/usage-events.ts): where new people stop, never who.
  const counted = useRef<Step | null>(null);
  useEffect(() => {
    if (step === undefined) return;
    if (step === null) {
      if (counted.current) countUsage("setup:done");
    } else if (step !== counted.current) {
      countUsage(`setup:${step}`);
    }
    counted.current = step;
  }, [step]);
  // Done on Add to Home Screen at the start: not asked again at the end.
  // Later is: they get the step once more after the reciters.
  const [installDone, setInstallDone] = useState(false);
  // A step is left, not replaced: the one before stays drawn for a moment,
  // sliding off the way you are going while the next comes in from the
  // other side (the owner, Nov 26 2026: "super seamless"). Each step used to
  // be cut to. `moved` keeps the first one from sliding in from nowhere.
  const [leavingStep, setLeavingStep] = useState<Step | null>(null);
  const [dir, setDir] = useState(1);
  const [moved, setMoved] = useState(false);
  const gone = useRef(0);
  const go = (next: Step) => {
    if (!step || next === step) return;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.clearTimeout(gone.current);
    setDir(ORDER.indexOf(next) > ORDER.indexOf(step) ? 1 : -1);
    setLeavingStep(calm ? null : step);
    setMoved(true);
    setStep(next);
    if (!calm) gone.current = window.setTimeout(() => setLeavingStep(null), STEP_OUT_MS);
  };
  // Asked from the start, so by the last step it is known whether there is
  // anything to set up on this phone (and the step doesn't wait on it).
  const notifications = useNotifications();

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
  const leave = () => {
    // The app's own end is the reminders: asked here, so RemindersOnce
    // doesn't ask again on the next open.
    if (place === "app") {
      try {
        localStorage.setItem(REMINDERS_ASKED, "1");
      } catch {}
    }
    setLeaving(true);
  };

  useEffect(() => {
    if (!open) return;
    return lockScroll();
  }, [open]);

  if (step === null) return null;
  if (step === undefined) {
    return (
      <div role="dialog" aria-modal="true" aria-label={LABELS.welcome} className="fixed inset-0 z-[75] overflow-hidden bg-bg">
        <SkyBackdrop />
      </div>
    );
  }

  // The picture step's own: Done keeps what was picked (the default, if
  // nothing was), Skip the default. Either way the account now has a
  // picture, which is what says all of this has been seen.
  // The last step only where there is something to set up: a Safari tab
  // (add to the Home Screen) or a Home Screen app with no reminder yet.
  // Push refused, unavailable or still unknown skips it.
  const { state: notify, subscribed } = notifications;
  // Android in a Chrome tab has push already, but nothing has put Layl on
  // its home screen yet, so it gets the step too (Nov 27 2026).
  const androidTab = typeof window !== "undefined" && isAndroid() && !isStandalone();
  const setupNeeded =
    androidTab ||
    (notify.kind === "install" && !(place === "safari" && installDone)) ||
    (notify.kind === "ready" && !(subscribed && notify.prefs.remindAt !== null));
  const finish = () => (setupNeeded ? go("setup") : leave());
  const nextAfterPicture = () => {
    if (reciters.length > 0) go("reciters");
    else finish();
  };
  const first = name?.trim().split(/\s+/)[0];

  const draw = (s: Step) =>
    s === "welcome" ? (
      <>
        {/* The sky fills everything above the words and button (no band of
            flat black under the water); they sit on the water's fade,
            centred under the ayah and the moon as sign-in is. */}
        <NightSky className="flex-1" />
        <div className="login-copy relative mx-auto -mt-10 flex w-full max-w-md flex-col px-7 pb-[calc(2.5rem+env(safe-area-inset-bottom))] text-center">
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
          <PrimaryButton onClick={() => go(place === "safari" ? "install" : "tour")}>Get started</PrimaryButton>
        </div>
      </>
    ) : s === "install" ? (
      <InstallWalkStep
        code={code}
        onDone={() => {
          setInstallDone(true);
          go("tour");
        }}
        onLater={() => go("tour")}
        onBack={firstStep === "welcome" ? () => go("welcome") : undefined}
      />
    ) : s === "tour" ? (
      <FirstOpenTour
        key={tourAtEnd ? "end" : "start"}
        startAtEnd={tourAtEnd}
        reciters={reciters}
        onDone={() => go("picture")}
        // Arriving by invite link skipped the welcome, and the app's welcome
        // was Safari's: nothing before the tour but Safari's install step.
        onBack={
          place === "safari" ? () => go("install") : place === "app" || welcomed ? undefined : () => go("welcome")
        }
      />
    ) : s === "picture" ? (
      <PictureStep
        onNext={nextAfterPicture}
        onBack={() => {
          setTourAtEnd(true);
          go("tour");
        }}
      />
    ) : s === "reciters" ? (
      <PickReciters reciters={reciters} onDone={finish} onBack={() => go("picture")} />
    ) : (
      <SetupStep
        notifications={notifications}
        code={code}
        onDone={leave}
        onBack={() => go(reciters.length > 0 ? "reciters" : "picture")}
      />
    );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={LABELS[step]}
      onTransitionEnd={(e) => e.target === e.currentTarget && leaving && setStep(null)}
      className={`fixed inset-0 z-[75] overflow-hidden bg-bg transition-opacity duration-500 ease-out ${
        leaving ? "pointer-events-none opacity-0" : "opacity-100"
      }`}
    >
      {/* One sky behind every step; they slide over it and it stays put. */}
      <SkyBackdrop />
      {(leavingStep === null ? [step] : [leavingStep, step]).map((s) => (
        <div
          key={s}
          // The one being left takes no taps and isn't read out.
          inert={s !== step}
          aria-hidden={s !== step || undefined}
          className={`absolute inset-0 flex flex-col overflow-x-hidden overflow-y-auto ${
            s !== step ? "step-out" : moved ? "step-in" : ""
          }`}
          style={{ "--step-dir": dir } as React.CSSProperties}
        >
          {draw(s)}
        </div>
      ))}
    </div>
  );
}

/** The steps in the order they come, for which way a move between two goes. */
const ORDER: Step[] = ["welcome", "install", "tour", "picture", "reciters", "setup"];
/** How long the step being left stays drawn: step-out's length, and a frame. */
const STEP_OUT_MS = 240;

const LABELS: Record<Step, string> = {
  welcome: "Welcome",
  install: "Add to Home Screen",
  tour: "What's here",
  picture: "Pick your icon",
  reciters: "Pick reciters",
  setup: "Set up",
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
      title="Pick your icon"
      onBack={onBack}
      footer={
        <Footer
          // Nothing is picked when this opens; Done waits for a pick.
          done={draft.kind === "initial" ? null : "Done"}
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
      {/* 84, not the sheet's 104: in a Safari tab, where an invite opens,
          the second row of emblems sat under Done (Simulator, Nov 26 2026). */}
      <div className={`px-3 pt-1 pb-3 ${GLASS}`}>
        <PictureChoices value={draft} onChange={setDraft} />
      </div>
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
    tapHaptic();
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

/** The tester's code, to paste into the Home Screen app, which keeps its own sign-in. */
function CodeToCopy({ code, compact }: { code: string | null; compact: boolean }) {
  const toast = useToast();
  if (!code) return null;
  return (
    <button
      type="button"
      onClick={() =>
        navigator.clipboard
          .writeText(code)
          .then(() => toast("Code copied"))
          .catch(() => toast("Couldn't copy", { failed: true }))
      }
      className={`flex w-full items-center gap-3 rounded-2xl border border-dashed border-white/20 px-4 text-left transition active:scale-[0.98] ${compact ? "mt-4 min-h-12" : "mt-3 min-h-14"}`}
    >
      <span className="min-w-0 flex-1">
        <span className={`block text-muted ${compact ? "text-[12px]" : "text-[13px]"}`}>It asks for your code once. Tap to copy.</span>
        <span className={`block font-mono tracking-[0.12em] ${compact ? "text-[16px]" : "text-lg"}`}>{code}</span>
      </span>
      <Copy size={18} className="text-muted" />
    </button>
  );
}

/**
 * Add to Home Screen as Safari's own screens play it (components/install-walk,
 * the owner's pick, Dec 1 2026), the code under it, and "Start here" pointing
 * at Safari's ≡. Drawn whatever the notifications state says: as the first
 * step it comes before that is known, and "loading" fell through to the
 * notification switches.
 */
function InstallWalkStep({
  code,
  onDone,
  onLater,
  onBack,
}: {
  code: string | null;
  onDone: () => void;
  onLater: () => void;
  onBack?: () => void;
}) {
  return (
    <StepFrame
      title="Add Layl to your Home Screen"
      onBack={onBack}
      footer={
        <>
          <Footer done="Done" onDone={onDone} onSkip={onLater} skip="Later" />
          <StartHere />
        </>
      }
    >
      <InstallWalk />
      <CodeToCopy code={code} compact />
    </StepFrame>
  );
}

/**
 * The last step, setting the phone up for the streak: the tour's option B
 * (`mockups/tour`, Nov 25 2026). An invite opens in Safari, where iOS sends
 * no notifications, and until this step nothing in first-open said to add
 * Layl to the Home Screen; it was only under Settings → Notifications. So in
 * a Safari tab: the three steps, and the tester's code beside them, since the
 * Home Screen app keeps its own sign-in and asks for it. In the Home Screen
 * app (or a browser with push): every kind of notification with its switch
 * and the reminder's time, then iOS's prompt from the Turn on tap. That is
 * option 2 of `mockups/notifications/revamp/5-allow`, the owner's pick, Nov
 * 27 2026: the step it replaced said "One reminder" and showed the streak
 * reminder alone, while Allow also turned on Al-Kahf and new recitations.
 */
function SetupStep({
  notifications,
  code,
  onDone,
  onBack,
}: {
  notifications: ReturnType<typeof useNotifications>;
  code: string | null;
  onDone: () => void;
  /** None where nothing came before (the Home Screen app's own ask). */
  onBack?: () => void;
}) {
  const { state, saving, update } = notifications;
  const toast = useToast();
  // The time is kept apart from the draft, so switching the reminder off
  // and on again comes back to the time that was chosen.
  const [at, setAt] = useState<number>(REMIND_AT_PRESETS[1]);
  // Nothing is saved or asked of iOS until Turn on: what Allow keeps is
  // exactly what these switches show. Three on, as a first "on" has been
  // since Nov 24 2026; Circles and the week are asked for.
  const [draft, setDraft] = useState<NotifyPrefs>({ remindAt: REMIND_AT_PRESETS[1], kahf: true, followed: true, circles: false, weekly: false });
  // Android first offers the home screen, then notifications in the same
  // tab: push works there, and the permission carries over to the installed
  // app, which shares Chrome's sign-in too, so no code is shown.
  const [androidInstall, setAndroidInstall] = useState(() => isAndroid() && !isStandalone());
  const canPrompt = useSyncExternalStore(subscribeInstall, canPromptInstall, () => false);
  const notifyNeeded = state.kind === "ready" && !(notifications.subscribed && state.prefs.remindAt !== null);
  const afterInstall = () => (notifyNeeded ? setAndroidInstall(false) : onDone());

  if (androidInstall) {
    return (
      <StepFrame
        title="Add Layl to your phone"
        subtitle="Opens like any app, from your home screen."
        onBack={onBack}
        footer={
          canPrompt ? (
            <>
              <PrimaryButton
                onClick={() =>
                  void promptInstall().then((ok) => {
                    if (ok) toast("Layl is on your home screen");
                    afterInstall();
                  })
                }
              >
                Install Layl
              </PrimaryButton>
              <button type="button" onClick={afterInstall} className="mt-1 h-12 w-full text-sm font-semibold text-muted">
                Later
              </button>
            </>
          ) : (
            <Footer done="Done" onDone={afterInstall} onSkip={afterInstall} skip="Later" />
          )
        }
      >
        <div className="mb-3 flex flex-col items-center gap-1">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/icons/icon-192.png" alt="" className="size-[58px] rounded-full shadow-[0_10px_30px_rgba(0,0,0,0.5)]" />
          <span className="text-[12px] font-medium">Layl</span>
        </div>
        {!canPrompt && <AndroidInstallStepList glass />}
      </StepFrame>
    );
  }

  const copyCode = (compact: boolean) => <CodeToCopy code={code} compact={compact} />;

  // Safari 26+ on an iPhone: Safari's own recording, played (the owner's
  // pick, Dec 1 2026). Anywhere its buttons sit elsewhere, the written steps.
  if (state.kind === "install" && typeof navigator !== "undefined" && safariLikeRecording(navigator.userAgent)) {
    return <InstallWalkStep code={code} onDone={onDone} onLater={onDone} onBack={onBack} />;
  }

  if (state.kind === "install") {
    // Instagram's own browser, where a DM'd invite opens: its bars leave
    // less height, and the code matters more (Safari opens signed out), so
    // the icon gives its place to the code, which sat under Done.
    const inApp = typeof navigator !== "undefined" && inAppBrowser(navigator.userAgent);
    return (
      <StepFrame
        title="Add Layl to your phone"
        subtitle="Opens like any app. Reminders only work there."
        onBack={onBack}
        footer={<Footer done="Done" onDone={onDone} onSkip={onDone} skip="Later" />}
      >
        {/* What they are making, before how: Layl's icon as it will sit
            among their apps. The steps alone named three things to tap and
            never said what for. */}
        {!inApp && (
          <div className="mb-3 flex flex-col items-center gap-1">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/icons/icon-192.png" alt="" className="size-[58px] rounded-[15px] shadow-[0_10px_30px_rgba(0,0,0,0.5)]" />
            <span className="text-[12px] font-medium">Layl</span>
          </div>
        )}
        <InstallStepList glass inApp={inApp} />
        {copyCode(inApp)}
      </StepFrame>
    );
  }

  const set = (change: Partial<NotifyPrefs>) => setDraft((d) => ({ ...d, ...change }));
  return (
    <StepFrame
      title="Notifications"
      subtitle="One or two a day at most."
      onBack={onBack}
      footer={
        <>
          <PrimaryButton
            disabled={saving || !anyOn(draft)}
            onClick={() => {
              // Straight from the tap: iOS asks permission only from a gesture.
              // Don't Allow is an answer too, and the welcome carries on.
              void update(draft).then((ok) => {
                if (ok || (typeof Notification !== "undefined" && Notification.permission === "denied")) onDone();
              });
            }}
          >
            Turn on
          </PrimaryButton>
          <button type="button" onClick={onDone} className="mt-1 h-12 w-full text-sm font-semibold text-muted">
            Not now
          </button>
        </>
      }
    >
      <div className="flex flex-1 flex-col justify-center pb-4">
        <div className={`${GLASS} overflow-hidden`}>
          <KindRow
            label="Streak reminder"
            hint="If you haven't listened"
            on={draft.remindAt !== null}
            onChange={(v) => set({ remindAt: v ? at : null })}
            first
          />
          {draft.remindAt !== null && (
            <ReminderTime
              glass
              chips={REMIND_AT_PRESETS}
              remindAt={draft.remindAt}
              disabled={saving}
              onPick={(t) => {
                setAt(t);
                set({ remindAt: t });
              }}
            />
          )}
          <KindRow label="Al-Kahf on Friday" on={draft.kahf} onChange={(v) => set({ kahf: v })} />
          <KindRow label="New from reciters you follow" on={draft.followed} onChange={(v) => set({ followed: v })} />
          <KindRow label="Circles" hint="When someone passes you" on={draft.circles} onChange={(v) => set({ circles: v })} />
          <KindRow label="Weekly summary" hint="Sunday evening" on={draft.weekly} onChange={(v) => set({ weekly: v })} />
        </div>
      </div>
    </StepFrame>
  );
}

/** One kind of notification on the last step: its name and its switch. */
function KindRow({
  label,
  hint,
  on,
  onChange,
  first = false,
}: {
  label: string;
  hint?: string;
  on: boolean;
  onChange: (on: boolean) => void;
  first?: boolean;
}) {
  return (
    // Shorter on a short phone: at 667px tall (an iPhone SE) the fifth row
    // sat under Turn on, seen at that size in WebKit.
    <div className={`flex min-h-[60px] items-center gap-2 pr-1.5 pl-4 [@media(max-height:700px)]:min-h-[49px] ${first ? "" : "border-t border-white/10"}`}>
      <span className="min-w-0 flex-1 py-2 [@media(max-height:700px)]:py-0.5">
        <span className="block text-base leading-snug font-medium">{label}</span>
        {hint && <span className="block text-[13px] leading-snug text-muted">{hint}</span>}
      </span>
      <Switch on={on} label={label} onChange={onChange} />
    </div>
  );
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
      {/* Centred, as sign-in, the welcome and the tour's words are. */}
      <h1 className={`-mt-1 text-center text-[30px] leading-[1.08] font-black tracking-[-0.03em] text-balance ${subtitle ? "mb-2" : "mb-5"}`}>{title}</h1>
      {subtitle && <p className="mx-auto mb-4 max-w-[310px] text-center text-[15px] leading-snug text-[#c0c9d3]">{subtitle}</p>}
      {children}
      {/* Pinned: the Letter tab's thirty letters pushed Done and Skip off the
          bottom of the screen (seen walking a new tester through in the
          Simulator, Nov 22 2026), and a step with no visible way on is a
          dead end. */}
      <div className="sticky bottom-0 -mx-5 mt-auto bg-linear-to-t from-bg from-70% to-transparent px-5 pt-8 pb-[calc(1rem+env(safe-area-inset-bottom))]">
        {footer}
      </div>
    </div>
  );
}

/** Done (or nothing yet to be done) over Skip. */
function Footer({
  done,
  onDone,
  onSkip,
  skip = "Skip",
}: {
  done: string | null;
  onDone: () => void;
  onSkip: () => void;
  skip?: string;
}) {
  return (
    <>
      <PrimaryButton onClick={onDone} disabled={done === null}>
        {done ?? "Done"}
      </PrimaryButton>
      <button type="button" onClick={onSkip} className="mt-1 h-12 w-full text-sm font-semibold text-muted">
        {skip}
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
