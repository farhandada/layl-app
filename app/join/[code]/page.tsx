import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import NightSky from "@/components/night-sky";
import JoinSubmit from "@/components/join-submit";
import ScrollToEnd from "@/components/scroll-to-end";
import OpenInSafari from "@/components/open-in-safari";
import { SESSION_COOKIE, sessionFrom } from "@/lib/auth";
import { inviteCodeFromLink } from "@/lib/invite-code";
import { clientKey, rateLimit } from "@/lib/rate-limit";
import { findTesterForLink } from "@/lib/testers";
import { inAppBrowser } from "@/lib/install-walk";

export const dynamic = "force-dynamic";
export const metadata = { title: "Join · Layl" };

/**
 * A tester's invite link. It used to sign them in the moment it opened, on
 * every device, for as long as they were switched on; an invite sent into a
 * group chat was then everyone's (the owner, Nov 22 2026). Now it works once,
 * and only for the tap on Join: see the button's route for why opening it
 * can't be what spends it. After that it sends whoever opens it to sign in,
 * where the tester's code goes on working.
 *
 * The tester themselves, opening it again on a phone already signed in as
 * them, just goes home.
 */
export default async function JoinPage({ params }: { params: Promise<{ code: string }> }) {
  const h = await headers();
  if (!rateLimit(`login:${clientKey(new Request("http://join", { headers: h }))}`, 10, 600).ok) {
    redirect("/login?error=limited");
  }
  const { code } = await params;
  let tail = code;
  try {
    tail = decodeURIComponent(code);
  } catch {}
  const typed = inviteCodeFromLink(tail);
  const tester = typed ? await findTesterForLink(typed) : null;
  if (!tester) redirect("/login?error=invite");

  const session = await sessionFrom((await cookies()).get(SESSION_COOKIE)?.value);
  // The tutorial account's link is for opening again and again: its Get
  // started wipes it and runs first-open from the start (resetIfTutorial).
  if (!tester.resetsOnSignIn) {
    if (session?.accountId === tester.id) redirect("/");
    if (tester.inviteLinkUsedAt) redirect("/login?error=invite-used");
  }
  const first = tester.name.trim().split(/\s+/)[0];
  // Tapped in an Instagram DM, the link opens in Instagram's own browser
  // (the launch, Dec 8 2026), where first-open's Home Screen step can't play
  // Safari's step-by-step recording and Add to Home Screen doesn't exist. So
  // the first offer there is Safari, with this same link unspent: iOS opens
  // an `x-safari-https:` address in Safari from an app's browser. Continue
  // here stays, for a phone where it doesn't.
  const inApp = inAppBrowser(h.get("user-agent") ?? "");
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "";
  const inSafari = `x-safari-https://${host}/join/${typed}`;

  return (
    <main className="flex min-h-dvh flex-col bg-bg">
      {/* The sky fills everything above the words and button; they sit on
          the water's fade. */}
      <NightSky className="flex-1" />
      {/* Centred, as sign-in is: the ayah and the moon above are on the
          centre line, and these words used to start at the left under them
          (Nov 26 2026). */}
      <div className="login-copy relative mx-auto -mt-10 flex w-full max-w-md flex-col px-7 pb-[calc(2.5rem+env(safe-area-inset-bottom))] text-center">
        <p className="text-[15px] font-bold tracking-[0.25em] text-accent">LAYL</p>
        {/* The first-open welcome's own words and button: this page is that
            screen now, for anyone arriving by link (components/first-open.tsx
            goes straight to the picture after it). */}
        <h1 className="mt-3 mb-7 text-[44px] leading-none font-black tracking-[-0.04em]">
          Welcome,
          <br />
          {first}.
        </h1>
        {/* A plain form, so it works before any script has loaded. */}
        {inApp ? (
          <>
            <ScrollToEnd />
            <OpenInSafari href={inSafari} />
            <a
              href={inSafari}
              className="flex h-14 w-full items-center justify-center rounded-full bg-accent text-base font-semibold text-black transition active:scale-[0.98]"
            >
              Open in Safari
            </a>
            <p className="mt-3 text-[13px] text-muted">Or ••• at the top right, then Open in external browser</p>
            <form method="post" action={`/join/${typed}/go`} className="mt-2">
              <JoinSubmit className="h-12 w-full text-sm font-semibold text-muted">Continue here</JoinSubmit>
            </form>
          </>
        ) : (
          <form method="post" action={`/join/${typed}/go`}>
            <JoinSubmit className="h-14 w-full rounded-full bg-accent text-base font-semibold text-black transition active:scale-[0.98]" />
          </form>
        )}
      </div>
    </main>
  );
}
