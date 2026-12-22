import { cookies, headers } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import FriendAddButton from "@/components/friend-add-button";
import JoinSignedOut from "@/components/join-signed-out";
import NightSky from "@/components/night-sky";
import { liveSession } from "@/lib/account-access";
import { SESSION_COOKIE } from "@/lib/auth";
import { FRIENDS_SEE } from "@/lib/friend-link";
import { friendInvite } from "@/lib/friends";
import { inAppBrowser } from "@/lib/install-walk";
import { formatInviteCode, inviteCodeFromLink } from "@/lib/invite-code";
import { LAYL_SPOTS, listenersOnLayl } from "@/lib/invite-group";
import { clientKey, rateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";
export const metadata = { title: "Add a friend · Layl" };

/**
 * A person's friend link, for anyone they send it to (the owner's picks,
 * Dec 21 2026). The circle link's twin (app/c/[code]), and it keeps that
 * page's rules: opening it shows whose it is and changes nothing, since
 * Messages opens a link on the sender's phone to draw its preview; only the
 * button makes the friendship. Signed in, one button and never a second
 * account. Signed out, first name and last initial make an account that is
 * their friend (./go), counted toward LAYL_SPOTS.
 *
 * The line under the button says what friends see. That line is the consent
 * (lib/friends.ts): there is no request and no accept after it.
 */
export default async function FriendLinkPage({
  params,
  searchParams,
}: {
  params: Promise<{ code: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const { code } = await params;
  let tail = code;
  try {
    tail = decodeURIComponent(code);
  } catch {}
  const typed = inviteCodeFromLink(tail);
  const h = await headers();
  const session = await liveSession((await cookies()).get(SESSION_COOKIE)?.value);
  if (!session && !rateLimit(`circle-page:${clientKey(new Request("http://join", { headers: h }))}`, 60, 600).ok) {
    redirect("/login?error=limited");
  }
  const friend = typed ? await friendInvite(typed) : null;

  if (!session) {
    const host = h.get("x-forwarded-host") ?? h.get("host") ?? "";
    const path = typed ? `/f/${formatInviteCode(typed)}` : "/";
    const laylFull = friend ? (await listenersOnLayl()) >= LAYL_SPOTS : false;
    const open = !!friend && !laylFull;
    return (
      <JoinSignedOut
        button="Join Layl"
        note={`${FRIENDS_SEE}.`}
        heading={friend?.name ?? "That link isn't active."}
        who={friend ? "Wants to be friends on Layl." : null}
        full={laylFull ? "Layl is full for now." : null}
        action={open ? `${path}/go` : null}
        error={(await searchParams).error === "name"}
        signIn={friend ? `/login?next=${encodeURIComponent(path)}` : "/login"}
        // No "Copy for the app": the app's Join with a code takes a circle's
        // link, not a friend's. Signing in here with their code comes back.
        link={null}
        inSafari={open && inAppBrowser(h.get("user-agent") ?? "") ? `x-safari-https://${host}${path}` : null}
      />
    );
  }

  // Your own link, or someone already your friend's: nothing to add.
  if (friend?.id === session.accountId) redirect("/account/friends");

  return (
    <main className="flex min-h-dvh flex-col bg-bg">
      <NightSky className="flex-1" />
      <div className="login-copy relative mx-auto -mt-10 flex w-full max-w-md flex-col px-7 pb-[calc(2.5rem+env(safe-area-inset-bottom))] text-center">
        {friend ? (
          <>
            <p className="text-[12px] font-bold tracking-[0.16em] text-accent uppercase">Friends on Layl</p>
            <h1 className="mt-2 mb-7 text-[40px] leading-[1.05] font-black tracking-[-0.03em] break-words">{friend.name}</h1>
            <FriendAddButton code={typed!} />
            <p className="mt-3 text-center text-[13px] text-muted">{FRIENDS_SEE}.</p>
          </>
        ) : (
          <h1 className="mb-7 text-[34px] leading-tight font-black tracking-[-0.03em]">That link isn&apos;t active.</h1>
        )}
        <Link href="/" className="mt-2 flex min-h-12 items-center justify-center rounded-full text-[15px] font-semibold text-muted">
          {friend ? "Not now" : "Go to Layl"}
        </Link>
      </div>
    </main>
  );
}
