import { cookies, headers } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import CircleJoinButton from "@/components/circle-join";
import CopyInvite from "@/components/copy-invite";
import { SkyBackdrop, Stars } from "@/components/first-open-sky";
import InAppGate from "@/components/in-app-gate";
import NameBoxes from "@/components/name-boxes";
import NightSky from "@/components/night-sky";
import { liveSession } from "@/lib/account-access";
import { SESSION_COOKIE } from "@/lib/auth";
import { circleLink } from "@/lib/circle-sky";
import { circleInvite } from "@/lib/circles";
import { inAppBrowser } from "@/lib/install-walk";
import { formatInviteCode, inviteCodeFromLink } from "@/lib/invite-code";
import { LAYL_SPOTS, listenersOnLayl } from "@/lib/invite-group";
import { prisma } from "@/lib/prisma";
import { clientKey, rateLimit } from "@/lib/rate-limit";
import { countUsage } from "@/lib/usage-store";

export const dynamic = "force-dynamic";
export const metadata = { title: "Join a circle · Layl" };

/**
 * A circle's invite link, for anyone a friend sends it to. Opening it shows
 * what joining means and changes nothing: Messages opens a link on the
 * sender's phone to draw its preview, so only the button joins.
 *
 * Signed in, one button. Signed out, first name and last initial make an
 * account in the circle (./go), with a way in for someone already on Layl
 * whose sign-in lives in the Home Screen app: without it they would end up
 * with a second account and a second streak.
 */
export default async function CircleInvitePage({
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
  // A stranger's opens are bounded, and generously: a family on one wifi
  // opens the same link eight times over, previews included.
  if (!session && !rateLimit(`circle-page:${clientKey(new Request("http://join", { headers: h }))}`, 60, 600).ok) {
    redirect("/login?error=limited");
  }
  const invite = typed ? await circleInvite(typed) : null;

  if (!session) {
    const host = h.get("x-forwarded-host") ?? h.get("host") ?? "";
    const proto = h.get("x-forwarded-proto") ?? "https";
    const path = typed ? `/c/${formatInviteCode(typed)}` : "/";
    const laylFull = invite && !invite.full ? (await listenersOnLayl()) >= LAYL_SPOTS : false;
    const open = !!invite && !invite.full && !laylFull;
    if (invite) countUsage("join:page");
    return (
      <SignedOut
        heading={invite?.name ?? "That invite isn't active."}
        who={invite ? who(invite.names) : null}
        full={invite?.full ? "This circle is full." : laylFull ? "Layl is full for now." : null}
        action={open ? `${path}/go` : null}
        error={(await searchParams).error === "name"}
        signIn={invite ? `/login?next=${encodeURIComponent(path)}` : "/login"}
        link={invite ? circleLink(`${proto}://${host}`, typed!) : null}
        inSafari={open && inAppBrowser(h.get("user-agent") ?? "") ? `x-safari-https://${host}${path}` : null}
      />
    );
  }

  if (invite) {
    const member = await prisma.circleMember.findUnique({
      where: { circleId_accountId: { circleId: invite.id, accountId: session.accountId } },
      select: { circleId: true },
    });
    if (member) redirect(`/circles/${invite.id}`);
  }

  return (
    <main className="flex min-h-dvh flex-col bg-bg">
      <NightSky className="flex-1" />
      {/* Centred, as sign-in is: the ayah and the moon above are on the
          centre line, and these words used to start at the left under them
          (Nov 26 2026). */}
      <div className="login-copy relative mx-auto -mt-10 flex w-full max-w-md flex-col px-7 pb-[calc(2.5rem+env(safe-area-inset-bottom))] text-center">
        {invite ? (
          <>
            <p className="text-[12px] font-bold tracking-[0.16em] text-accent uppercase">You&apos;re invited</p>
            <h1 className="mt-2 text-[40px] leading-[1.05] font-black tracking-[-0.03em] break-words">{invite.name}</h1>
            <p className="mt-2 mb-7 text-[15px] text-[#c0c9d3]">{who(invite.names)}</p>
            {invite.full ? (
              <p className="mb-4 text-[15px] font-semibold text-red-400">This circle is full.</p>
            ) : (
              <CircleJoinButton code={typed!} />
            )}
            <p className="mt-3 text-center text-[13px] text-muted">They&apos;ll see your minutes each day. Leave any time.</p>
          </>
        ) : (
          <>
            <h1 className="mb-7 text-[34px] leading-tight font-black tracking-[-0.03em]">That invite isn&apos;t active.</h1>
          </>
        )}
        <Link
          href="/"
          className="mt-2 flex min-h-12 items-center justify-center rounded-full text-[15px] font-semibold text-muted"
        >
          {invite ? "Not now" : "Go to Layl"}
        </Link>
      </div>
    </main>
  );
}

const QUIET = "flex min-h-12 items-center justify-center rounded-full bg-white/[0.07] text-[14px] font-semibold text-text";

/**
 * On the open link's sky and boxes rather than sign-in's scene: under the
 * ayah and the moon the boxes and button would start below Safari's bar.
 */
function SignedOut(props: {
  heading: string;
  who: string | null;
  full: string | null;
  action: string | null;
  error: boolean;
  signIn: string;
  link: string | null;
  inSafari: string | null;
}) {
  return (
    <main className="relative flex min-h-dvh flex-col overflow-hidden bg-bg">
      <SkyBackdrop />
      <Stars className="absolute inset-x-0 top-0 h-[55%] w-full" />
      <div className="relative mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-7 pt-[calc(env(safe-area-inset-top)+2rem)] pb-[calc(2rem+env(safe-area-inset-bottom))] text-center">
        <p className="text-[15px] font-bold tracking-[0.25em] text-accent">LAYL</p>
        {props.who && <p className="mt-6 text-[12px] font-bold tracking-[0.16em] text-muted uppercase">You&apos;re invited</p>}
        <h1 className="mt-2 text-[40px] leading-[1.05] font-black tracking-[-0.04em] break-words">{props.heading}</h1>
        {props.who && <p className="mt-2 text-[15px] text-[#c0c9d3]">{props.who}</p>}
        {props.full && <p className="mt-5 text-[15px] font-semibold text-red-400">{props.full}</p>}
        {props.action && (
          <div className="mt-6">
            <NameBoxes action={props.action} error={props.error} button="Join circle" />
            <p className="mt-3 text-[13px] text-muted">They&apos;ll see your minutes each day. Leave any time.</p>
          </div>
        )}
        {props.link ? (
          <div className="mt-6">
            <p className="mb-2 text-[13px] font-semibold text-muted">Already on Layl?</p>
            <div className="grid grid-cols-2 gap-2.5">
              <a href={props.signIn} className={QUIET}>
                Sign in
              </a>
              <CopyInvite link={props.link} className={QUIET} />
            </div>
          </div>
        ) : (
          <a href={props.signIn} className="mt-6 flex h-12 items-center justify-center text-sm font-semibold text-muted">
            Have a code? Sign in
          </a>
        )}
      </div>
      {props.inSafari && <InAppGate safariHref={props.inSafari} />}
    </main>
  );
}

function who(names: string[]): string {
  if (names.length === 0) return "No one's in it yet.";
  if (names.length === 1) return `${names[0]} is in it.`;
  if (names.length === 2) return `${names[0]} and ${names[1]} are in it.`;
  const rest = names.length - 2;
  return `${names[0]}, ${names[1]} and ${rest} ${rest === 1 ? "other" : "others"} are in it.`;
}
