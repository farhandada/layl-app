import { redirect } from "next/navigation";
import Link from "next/link";
import NightSky from "@/components/night-sky";
import CircleJoinButton from "@/components/circle-join";
import { currentAccount } from "@/lib/account";
import { circleInvite } from "@/lib/circles";
import { inviteCodeFromLink } from "@/lib/invite-code";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
export const metadata = { title: "Join a circle · Layl" };

/**
 * A circle's invite link. Signed in by the proxy before it gets here (a
 * signed-out phone is sent to sign in and brought back). Opening it shows
 * what joining means and changes nothing: Messages opens a link on the
 * sender's phone to draw its preview, so only the button joins.
 */
export default async function CircleInvitePage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  let tail = code;
  try {
    tail = decodeURIComponent(code);
  } catch {}
  const typed = inviteCodeFromLink(tail);
  const invite = typed ? await circleInvite(typed) : null;

  if (invite) {
    const { accountId } = await currentAccount();
    const member = await prisma.circleMember.findUnique({
      where: { circleId_accountId: { circleId: invite.id, accountId } },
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

function who(names: string[]): string {
  if (names.length === 0) return "No one's in it yet.";
  if (names.length === 1) return `${names[0]} is in it.`;
  if (names.length === 2) return `${names[0]} and ${names[1]} are in it.`;
  const rest = names.length - 2;
  return `${names[0]}, ${names[1]} and ${rest} ${rest === 1 ? "other" : "others"} are in it.`;
}
