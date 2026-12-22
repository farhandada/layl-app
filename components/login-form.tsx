"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { forgetCachedPages } from "@/lib/forget-pages";
import { dropOthersNotifications } from "@/lib/stop-notifications";
import { INVITE_CODE_LENGTH, codeFromTyping } from "@/lib/invite-code";

/**
 * Sign-in: a tester's invite code in eight boxes, or the owner's password.
 *
 * The owner's pick, Nov 26 2026 (mockups/login). It was one box labelled
 * "Password or code" that drew whatever was typed as dots. A tester only ever
 * has a code, a code is no secret from the person holding it, and dots hid a
 * wrong letter. Now the code is the screen: eight boxes in the shape the
 * invite writes it, the letters shown, signing in on the last one. The
 * password is one tap away and a phone remembers which it used, so the
 * owner's opens on the password.
 */
export default function LoginForm({
  next,
  initialError = null,
}: {
  next: string;
  /** Set when a script-less submit came back refused. */
  initialError?: string | null;
}) {
  // False in the server's HTML and until the script runs, true after; see the
  // note on Shell.
  const hydrated = useSyncExternalStore(
    noSubscribe,
    () => true,
    () => false,
  );
  const mode = useSyncExternalStore(subscribeMode, readMode, () => "code" as const);
  // The refusal a script-less submit came back with shows until the first
  // new try, whichever way that is made.
  const [error, setError] = useState<string | null>(initialError);
  const [pending, setPending] = useState(false);

  // Back from a circle's page, Safari restores this one still waiting.
  useEffect(() => {
    const reset = (e: PageTransitionEvent) => {
      if (e.persisted) setPending(false);
    };
    window.addEventListener("pageshow", reset);
    return () => window.removeEventListener("pageshow", reset);
  }, []);

  async function signIn(secret: string) {
    if (pending) return;
    setPending(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: secret }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(
          res.status === 429
            ? (data.error ?? "Too many tries. Wait a few minutes.")
            : mode === "code"
              ? "That code didn't work"
              : "Incorrect password",
        );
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
      const { goto } = (await res.json().catch(() => ({}))) as { goto?: string };
      if (goto) {
        window.location.assign(goto);
        return;
      }
      await Promise.all([forgetCachedPages(), dropOthersNotifications()]);
      window.location.replace(next);
    } catch {
      setError("No connection. Try again.");
      setPending(false);
    }
  }

  return (
    <Shell hydrated={hydrated}>
      {/* Here, not on the page, because it names whichever of the two is
          being asked for: it read "Enter your invite code" over the password
          field until it moved (Simulator, Nov 26 2026). */}
      <h1 className="mt-2.5 mb-[18px] text-[23px] leading-tight font-extrabold tracking-[-0.03em]">
        {mode === "code" ? "Enter your invite code" : "Enter your password"}
      </h1>
      <input type="hidden" name="next" value={next} />
      {mode === "code" ? (
        <CodeBoxes hydrated={hydrated} pending={pending} onTyping={() => setError(null)} onCode={signIn} />
      ) : (
        <PasswordField hydrated={hydrated} pending={pending} onTyping={() => setError(null)} onSubmit={signIn} />
      )}

      {error && <p className="text-center text-sm text-red-400">{error}</p>}

      <button
        type="button"
        onClick={() => {
          setError(null);
          writeMode(mode === "code" ? "password" : "code");
        }}
        className="mx-auto flex min-h-12 items-center px-4 text-[15px] font-semibold text-text"
      >
        {mode === "code" ? "Use a password" : "Use an invite code"}
      </button>
    </Shell>
  );
}

/**
 * Eight boxes drawn over one real field.
 *
 * One field, not eight: iOS pastes into one field, moves its cursor in one,
 * and deletes backwards through one, and eight would each need all of that
 * rebuilt by hand. The field covers the boxes with its own text and cursor
 * transparent, and the boxes draw what it holds.
 *
 * A paste of the whole invite message finds the code in it
 * (codeFromTyping). The eighth letter signs in: there is nothing left to
 * decide, so there is no button to find.
 */
function CodeBoxes({
  hydrated,
  pending,
  onTyping,
  onCode,
}: {
  hydrated: boolean;
  pending: boolean;
  onTyping: () => void;
  onCode: (code: string) => void;
}) {
  const [value, setValue] = useState("");
  const [focused, setFocused] = useState(false);
  const half = INVITE_CODE_LENGTH / 2;
  // The box the next letter goes in; the last one once all are full.
  const at = Math.min(value.length, INVITE_CODE_LENGTH - 1);

  const box = (i: number) => (
    <span
      key={i}
      className={`flex h-[52px] min-w-0 flex-1 basis-0 items-center justify-center rounded-xl border-[1.5px] bg-surface text-[23px] font-bold text-text transition-colors ${
        hydrated && focused && i === at ? "border-accent" : "border-border"
      }`}
    >
      {value[i] ??
        (hydrated && focused && i === at ? (
          <span className="h-[22px] w-0.5 rounded-full bg-accent motion-safe:animate-pulse" />
        ) : null)}
    </span>
  );

  return (
    <div className={`relative transition-opacity ${pending ? "opacity-50" : ""}`}>
      <div aria-hidden className="flex items-center gap-1.5">
        {Array.from({ length: half }, (_, i) => box(i))}
        <span className="h-0.5 w-3 shrink-0 rounded-full bg-[#46525f]" />
        {Array.from({ length: half }, (_, i) => box(half + i))}
      </div>
      {/* 16px, or iOS zooms the page when the field takes focus. Named "key"
          so that before the script loads, Return posts it as the form's own
          field (see Shell); the server reads a code with or without its
          hyphen. Nothing here Safari can take for a password: see
          PasswordField on what that costs. */}
      <input
        type="text"
        name="key"
        aria-label="Invite code"
        autoFocus
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="characters"
        spellCheck={false}
        enterKeyHint="go"
        value={value}
        onChange={(e) => {
          // Not `disabled` while a code is being checked: a disabled field
          // loses focus, so a wrong code put the keyboard away and the
          // tester had to tap the boxes again to fix one letter (seen in the
          // Simulator). Typing is just not taken until the answer is back.
          if (pending) return;
          const code = codeFromTyping(e.target.value);
          onTyping();
          setValue(code);
          if (code.length === INVITE_CODE_LENGTH && code !== value) onCode(code);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && hydrated) {
            e.preventDefault();
            if (value.length === INVITE_CODE_LENGTH) onCode(value);
          }
        }}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        className="absolute inset-0 h-full w-full bg-transparent text-[16px] text-transparent caret-transparent outline-none selection:bg-transparent"
      />
    </div>
  );
}

/**
 * The owner's password.
 *
 * Nothing here Safari can read as a sign-in — on purpose. iOS put "Save
 * Password?" over Home after every sign-in, asking for a user name this app
 * doesn't have. Measured in the iOS Simulator (iOS 27), the sheet still came
 * with: a text field drawn as dots by -webkit-text-security, alone and then
 * with sign-in started from the button's click so no submit event fired;
 * that field renamed from "password"; and a text field with its own text
 * hidden and dots drawn over it, inside the form. That last field with no
 * <form> around it is what stopped the sheet. So the field's text is
 * transparent, the div over it draws the dots, and once the script has loaded
 * there is no form. The cost: AutoFill won't offer a saved password here.
 *
 * Instagram's field, the owner's ask (Nov 23 2026: "not too intuitive …
 * emulate Instagram or Spotify"): the label sits inside and slides up small
 * once the field is tapped; the dots are big enough to count; Show reveals
 * them.
 */
function PasswordField({
  hydrated,
  pending,
  onTyping,
  onSubmit,
}: {
  hydrated: boolean;
  pending: boolean;
  onTyping: () => void;
  onSubmit: (password: string) => void;
}) {
  const [value, setValue] = useState("");
  const [focused, setFocused] = useState(false);
  const [shown, setShown] = useState(false);
  const field = useRef<HTMLInputElement>(null);

  // Read from the field itself, not from state kept by onChange. iOS fills a
  // saved password (and the Simulator types) without always firing the input
  // event React listens for, so the dots were in the box, state was still "",
  // and the button sat there with nothing to send.
  const submit = () => {
    const password = field.current?.value ?? "";
    if (password) onSubmit(password);
    else field.current?.focus();
  };

  return (
    <div className="space-y-3.5">
      <div className="relative">
        <input
          ref={field}
          type="text"
          name="key"
          aria-label="Password"
          autoFocus
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="none"
          spellCheck={false}
          value={value}
          onChange={(e) => {
            onTyping();
            setValue(e.target.value);
          }}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && hydrated) {
              e.preventDefault();
              submit();
            }
          }}
          className="peer h-[60px] w-full rounded-2xl border-[1.5px] border-border bg-surface pr-[72px] pl-4 text-left text-[17px] text-transparent caret-transparent selection:bg-transparent focus:border-accent focus:outline-none"
        />
        <div aria-hidden className="pointer-events-none absolute inset-y-0 right-[72px] left-4 overflow-hidden text-left">
          <span
            className={`absolute left-0 origin-left whitespace-nowrap text-muted transition-all duration-200 ease-out ${
              focused || value ? "top-2 text-xs font-medium" : "top-1/2 -translate-y-1/2 text-[17px]"
            }`}
          >
            Password
          </span>
          <div
            className={`absolute inset-x-0 bottom-2.5 flex h-6 items-center whitespace-nowrap transition-opacity duration-200 ${
              focused || value ? "opacity-100" : "opacity-0"
            }`}
          >
            {value &&
              (shown ? (
                <span className="text-[17px] text-text">{value.length > 26 ? "…" + value.slice(-26) : value}</span>
              ) : (
                <span className="text-[22px] leading-none tracking-[0.06em] text-text">
                  {/* The end of a long one, as a real field scrolls to it. */}
                  {value.length > 18 ? "…" + "•".repeat(18) : "•".repeat(value.length)}
                </span>
              ))}
            {focused && <span className="ml-0.5 h-5 w-0.5 rounded-full bg-accent motion-safe:animate-pulse" />}
          </div>
        </div>
        {value && (
          <button
            type="button"
            // Back into the field after the tap, so the keyboard stays up:
            // on iOS holding off the pointer's default did not keep focus.
            onPointerDown={(e) => e.preventDefault()}
            onClick={() => {
              setShown((v) => !v);
              field.current?.focus({ preventScroll: true });
            }}
            aria-label={shown ? "Hide password" : "Show password"}
            aria-pressed={shown}
            className="absolute inset-y-0 right-1 flex w-[64px] items-center justify-center text-sm font-semibold text-text"
          >
            {shown ? "Hide" : "Show"}
          </button>
        )}
      </div>

      <button
        type="button"
        disabled={pending}
        onClick={submit}
        // Dim until something is typed, as Instagram's Log in is, but still
        // pressable: a saved key filled in without an input event (see
        // submit) must not leave it dead.
        className={`h-14 w-full rounded-full bg-accent px-4 text-[17px] font-bold text-black transition active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40 ${
          value ? "" : "opacity-45"
        }`}
      >
        {pending ? "Signing in…" : "Sign in"}
      </button>
    </div>
  );
}

/**
 * A form before the script has loaded, a plain block after.
 *
 * The form is for a Return that lands first, on a slow connection: it posts
 * the field to the sign-in route, which answers a form with a redirect.
 * Without method and action the browser would fall back to GET on this page
 * and put what was typed in the address (seen in the dev log as
 * /login?password=…). Once the script is in charge there is no form at all,
 * which is what keeps iOS from offering to save a password (PasswordField).
 * Swapping one for the other remounts the field: anything typed before the
 * script arrived is cleared, and autoFocus puts the cursor back.
 */
function Shell({
  hydrated,
  children,
}: {
  hydrated: boolean;
  children: React.ReactNode;
}) {
  return hydrated ? (
    <div className="flex flex-col gap-2">{children}</div>
  ) : (
    <form method="post" action="/api/auth/login" className="flex flex-col gap-2">
      {children}
    </form>
  );
}

function noSubscribe() {
  return () => {};
}

/**
 * Which way this phone signs in, kept so the owner's opens on the password
 * and a tester's on the boxes. Outside React, read through
 * useSyncExternalStore: the server always draws the boxes, and a phone that
 * last used the password changes to it on hydration with no mismatch.
 */
type Mode = "code" | "password";
const MODE_KEY = "layl:signin-mode";
const modeListeners = new Set<() => void>();

function subscribeMode(onChange: () => void) {
  modeListeners.add(onChange);
  return () => {
    modeListeners.delete(onChange);
  };
}

function readMode(): Mode {
  try {
    return localStorage.getItem(MODE_KEY) === "password" ? "password" : "code";
  } catch {
    // Private browsing can refuse storage; the boxes are the default.
    return memoryMode;
  }
}

let memoryMode: Mode = "code";

function writeMode(mode: Mode) {
  memoryMode = mode;
  try {
    localStorage.setItem(MODE_KEY, mode);
  } catch {}
  for (const notify of modeListeners) notify();
}
