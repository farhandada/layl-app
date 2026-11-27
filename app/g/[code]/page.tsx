import { cookies, headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { Check } from "lucide-react";
import { GLASS, SkyBackdrop, Stars } from "@/components/first-open-sky";
import JoinSubmit from "@/components/join-submit";
import { SESSION_COOKIE, sessionFrom } from "@/lib/auth";
import { inviteCodeFromLink } from "@/lib/invite-code";
import { findInviteGroup } from "@/lib/invite-group";
import { clientKey, rateLimit } from "@/lib/rate-limit";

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
export default async function GroupInvitePage({ params }: { params: Promise<{ code: string }> }) {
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
