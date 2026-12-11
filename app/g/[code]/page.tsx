import { cookies, headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { Check } from "lucide-react";
import { GLASS, SkyBackdrop, Stars } from "@/components/first-open-sky";
import JoinSubmit from "@/components/join-submit";
import { SESSION_COOKIE, sessionFrom } from "@/lib/auth";
import { inviteCodeFromLink } from "@/lib/invite-code";
import { findInviteGroup } from "@/lib/invite-group";
import { clientKey, rateLimit } from "@/lib/rate-limit";
import InAppGate from "@/components/in-app-gate";
import { inAppBrowser } from "@/lib/install-walk";
import { countUsage } from "@/lib/usage-store";

export const dynamic = "force-dynamic";
export const metadata = { title: "Join · Layl" };

/**
 * A group invite: the group's name over a button per member, and a tap on
 * your own signs you in (lib/invite-group.ts says why a name works once).
 * On first-open's sky with its stars, not sign-in's full scene: under the
 * ayah and the moon, four names left only the first above Safari's bar
 * (Simulator, Nov 27 2026), and the owner's parents might never scroll.
 *
 * A member already signed in on this phone goes home; one whose name was
 * taken still sees it, greyed, with sign-in by code under the list.
 */
export default async function GroupInvitePage({
  params,
  searchParams,
}: {
  params: Promise<{ code: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const h = await headers();
  if (!rateLimit(`login:${clientKey(new Request("http://join", { headers: h }))}`, 10, 600).ok) {
    redirect("/login?error=limited");
  }
  const { code } = await params;
  const typed = inviteCodeFromLink(code);
  const group = typed ? await findInviteGroup(typed) : null;
  if (!group) notFound();

  const session = await sessionFrom((await cookies()).get(SESSION_COOKIE)?.value);
  if (session && group.members.some((m) => m.id === session.accountId)) redirect("/");

  if (group.spotsLeft !== null) {
    if (session?.role === "listener") redirect("/");
    countUsage("join:page");
    const inApp = inAppBrowser(h.get("user-agent") ?? "");
    const host = h.get("x-forwarded-host") ?? h.get("host") ?? "";
    return (
      <OpenJoin
        code={typed!}
        spotsLeft={group.spotsLeft}
        taken={group.taken!}
        spots={group.spots!}
        error={(await searchParams).error === "name"}
        inSafari={inApp ? `x-safari-https://${host}/g/${typed}` : null}
      />
    );
  }

  return (
    <main className="relative flex min-h-dvh flex-col overflow-hidden bg-bg">
      <SkyBackdrop />
      <Stars className="absolute inset-x-0 top-0 h-[55%] w-full" />
      <div className="relative mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-7 pt-[calc(env(safe-area-inset-top)+2rem)] pb-[calc(2rem+env(safe-area-inset-bottom))] text-center">
        <p className="text-[15px] font-bold tracking-[0.25em] text-accent">LAYL</p>
        <h1 className="mt-3 text-[40px] leading-[1.05] font-black tracking-[-0.04em] text-balance">{group.name}</h1>
        <p className="mt-3 mb-7 text-[17px] text-muted">Tap your name</p>
        <div className={`${GLASS} flex flex-col gap-2.5 p-3`}>
          {group.members.map((m) =>
            m.joined ? (
              <div
                key={m.id}
                className="flex h-14 w-full items-center justify-center gap-2 rounded-full border border-white/10 text-lg font-semibold text-muted"
              >
                {m.first}
                <span className="flex items-center gap-1 text-[13px] font-medium">
                  <Check size={14} aria-hidden /> Joined
                </span>
              </div>
            ) : (
              // A plain form each, so a name works before any script loads.
              <form key={m.id} method="post" action={`/g/${typed}/go`}>
                <input type="hidden" name="who" value={m.id} />
                <JoinSubmit className="h-14 w-full rounded-full bg-white/[0.09] text-lg font-semibold text-white transition active:scale-[0.98]">
                  {m.first}
                </JoinSubmit>
              </form>
            ),
          )}
        </div>
        <a href="/login" className="mt-4 flex h-12 items-center justify-center text-sm font-semibold text-muted">
          Have a code? Sign in
        </a>
      </div>
    </main>
  );
}

const BOX =
  "h-14 w-full rounded-2xl border-[1.5px] border-white/12 bg-white/[0.07] text-center text-xl font-semibold text-text outline-none placeholder:text-[#5d6a78] focus:border-accent";

/**
 * An open link (InviteGroup.spots): two boxes, first name and last initial,
 * and Join (the owner's pick, Dec 9 2026: mock-up 1's boxes, worded "As
 * friends will see you", with 2's spots line and 1's code line under it;
 * since Dec 11 the line reads "41 of 45 spots taken", the owner's ask).
 * No word "name" on a box: iOS offers Contact AutoFill for it (CLAUDE.md).
 * Inside Instagram it is walled off until opened in the phone's own browser
 * (InAppGate), as a tester's own invite is (app/join/[code]/page.tsx), so the
 * sign-in lands where Add to Home Screen is.
 */
function OpenJoin({ code, spotsLeft, taken, spots, error, inSafari }: { code: string; spotsLeft: number; taken: number; spots: number; error: boolean; inSafari: string | null }) {
  const full = spotsLeft === 0;
  return (
    <main className="relative flex min-h-dvh flex-col overflow-hidden bg-bg">
      <SkyBackdrop />
      <Stars className="absolute inset-x-0 top-0 h-[55%] w-full" />
      <div className="relative mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-7 pt-[calc(env(safe-area-inset-top)+2rem)] pb-[calc(2rem+env(safe-area-inset-bottom))] text-center">
        <p className="text-[15px] font-bold tracking-[0.25em] text-accent">LAYL</p>
        <h1 className="mt-3 text-[40px] leading-[1.05] font-black tracking-[-0.04em]">Join Layl</h1>
        <p className="mt-3 mb-7 text-[17px] text-muted">{full ? "Full for now" : "As friends will see you"}</p>
        {!full && (
          <form method="post" action={`/g/${code}/go`} className={`${GLASS} p-4`}>
            <div className="flex gap-2.5">
              <label className="min-w-0 flex-1 text-left">
                <span className="mb-2 block pl-1 text-[13px] font-semibold text-muted">First</span>
                <input
                  name="f"
                  required
                  maxLength={24}
                  autoComplete="off"
                  autoCapitalize="words"
                  autoCorrect="off"
                  spellCheck={false}
                  enterKeyHint="next"
                  className={BOX}
                />
              </label>
              <label className="w-[84px] shrink-0 text-left">
                <span className="mb-2 block pl-1 text-[13px] font-semibold text-muted">Initial</span>
                <input
                  name="l"
                  required
                  maxLength={1}
                  autoComplete="off"
                  autoCapitalize="characters"
                  autoCorrect="off"
                  spellCheck={false}
                  enterKeyHint="go"
                  className={BOX}
                />
              </label>
            </div>
            {error && <p className="mt-3 text-[14px] font-medium text-red-400">Letters only</p>}
            <JoinSubmit className="mt-4 h-14 w-full rounded-full bg-accent text-lg font-bold text-black transition active:scale-[0.98]">
              Join
            </JoinSubmit>
          </form>
        )}
        {!full && (
          <p className="mt-4 text-[14px] font-semibold text-accent">
            {Math.min(taken, spots)} of {spots} spots taken
          </p>
        )}
        <a href="/login" className="mt-1 flex h-12 items-center justify-center text-sm font-semibold text-muted">
          Have a code? Sign in
        </a>
      </div>
      {inSafari && !full && <InAppGate safariHref={inSafari} />}
    </main>
  );
}
