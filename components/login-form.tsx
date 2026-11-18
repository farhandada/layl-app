"use client";

import { useState, useSyncExternalStore } from "react";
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
      <div className="relative">
        <input
          type="text"
          name="key"
          aria-label="Sign-in key"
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
          className={`peer h-14 w-full rounded-2xl border-[1.5px] border-border bg-surface px-5 text-[17px] focus:border-accent focus:outline-none ${
            hydrated
              ? "text-transparent caret-transparent selection:bg-transparent"
              : "text-text placeholder:text-muted"
          }`}
        />
        {hydrated && (
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 flex items-center overflow-hidden px-5 text-[17px] whitespace-nowrap"
          >
            {value ? (
              <span className="tracking-[0.12em] text-text">
                {/* The end of a long password, as a real field scrolls to it:
                    past ~22 the dots ran off the right edge with the caret. */}
                {value.length > 22 ? "…" + "•".repeat(22) : "•".repeat(value.length)}
              </span>
            ) : (
              <span className="text-muted">Password or code</span>
            )}
            {focused && (
              <span className="ml-px h-[1.2em] w-0.5 rounded-full bg-accent motion-safe:animate-pulse" />
            )}
          </div>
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
        className="h-14 w-full rounded-full bg-accent px-4 text-[17px] font-bold text-black transition hover:brightness-110 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40"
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
