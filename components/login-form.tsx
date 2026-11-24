"use client";

import { useRef, useState, useSyncExternalStore } from "react";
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
  const [value, setValue] = useState("");
  const [focused, setFocused] = useState(false);
  // Show/Hide, as Instagram's and Spotify's password fields have it.
  const [shown, setShown] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  // False in the server's HTML and until the script runs, true after; see the
  // note on the field below.
  const hydrated = useSyncExternalStore(
    noSubscribe,
    () => true,
    () => false,
  );

  async function signIn(field: HTMLInputElement | null) {
    if (pending) return;
    // Read from the field itself, not from state kept by onChange. iOS fills
    // a saved password (and the Simulator types) without always firing the
    // input event React listens for, so the dots were in the box, state was
    // still "", and Continue sat disabled with no way to press it.
    const password = field?.value ?? "";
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
    // The <form> exists only until the script has loaded (see Shell): its
    // method and action are for a tap that lands first, on a slow connection.
    // Without them the browser falls back to GET on this page and puts the
    // password in the address (seen in the dev log as /login?password=…).
    <Shell hydrated={hydrated}>
      <input type="hidden" name="next" value={next} />
      {/* Nothing here Safari can read as a sign-in — on purpose. iOS put
          "Save Password?" over Home after every sign-in, asking for a user
          name this app doesn't have. Measured in the iOS Simulator (iOS 27),
          the sheet still came with: a text field drawn as dots by
          -webkit-text-security, alone and then with sign-in started from the
          button's click so no submit event fired; that field renamed from
          "password"; and a text field with its own text hidden and dots
          drawn over it, inside the form. That last field with no <form>
          around it is what stopped the sheet. So the field's text is
          transparent, the div over it draws the dots, and once the script
          has loaded there is no form. Swapping form for div remounts the
          field: anything typed before the script arrived is cleared, and
          autoFocus puts the cursor back.
          The cost: AutoFill won't offer a saved password here.
          Before the script loads it is a form with a dotted field, so a very
          quick tap may still get the sheet. */}
      {/* Instagram's field, the owner's ask (Nov 23 2026: "not too
          intuitive … emulate Instagram or Spotify"): the label sits inside
          and slides up small once the field is tapped, so what the field is
          for stays on screen while typing; the cursor starts where the text
          does (it used to sit after the placeholder); the dots are big enough
          to count; Show reveals them. Before the script loads it is the plain
          placeholder field below. */}
      <div className="relative">
        <input
          ref={field}
          type="text"
          name="key"
          aria-label="Password or code"
          autoFocus
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="none"
          spellCheck={false}
          placeholder={hydrated ? undefined : "Password or code"}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void signIn(e.currentTarget);
            }
          }}
          style={
            hydrated
              ? undefined
              : ({ WebkitTextSecurity: "disc" } as React.CSSProperties)
          }
          className={`peer h-[60px] w-full rounded-2xl border-[1.5px] border-border bg-surface text-[17px] focus:border-accent focus:outline-none ${
            hydrated
              ? "pr-[72px] pl-4 text-transparent caret-transparent selection:bg-transparent"
              : "px-5 text-text placeholder:text-muted"
          }`}
        />
        {hydrated && (
          <div aria-hidden className="pointer-events-none absolute inset-y-0 left-4 right-[72px] overflow-hidden">
            <span
              className={`absolute left-0 origin-left whitespace-nowrap text-muted transition-all duration-200 ease-out ${
                focused || value ? "top-2 text-xs font-medium" : "top-1/2 -translate-y-1/2 text-[17px]"
              }`}
            >
              Password or code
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
        )}
        {hydrated && value && (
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

      {error && <p className="px-1 text-sm text-red-400">{error}</p>}

      <button
        type="submit"
        disabled={pending}
        onClick={(e) => {
          if (!hydrated) return;
          e.preventDefault();
          void signIn(
            document.querySelector<HTMLInputElement>('input[name="key"]'),
          );
        }}
        // Dim until something is typed, as Instagram's Log in is, but still
        // pressable: a saved key filled in without an input event (see
        // signIn) must not leave it dead.
        className={`h-14 w-full rounded-full bg-accent px-4 text-[17px] font-bold text-black transition active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40 ${
          hydrated && !value ? "opacity-45" : ""
        }`}
      >
        {pending ? "Signing in…" : "Sign in"}
      </button>
    </Shell>
  );
}

/** A form before the script has loaded, a plain block after — see above. */
function Shell({
  hydrated,
  children,
}: {
  hydrated: boolean;
  children: React.ReactNode;
}) {
  return hydrated ? (
    <div className="space-y-3.5">{children}</div>
  ) : (
    <form method="post" action="/api/auth/login" className="space-y-3.5">
      {children}
    </form>
  );
}

function noSubscribe() {
  return () => {};
}
