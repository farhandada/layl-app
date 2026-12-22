import { liveSession } from "@/lib/account-access";
import { SESSION_COOKIE } from "@/lib/auth";
import { crossSite } from "@/lib/cross-site";
import { joinFriendAsNew } from "@/lib/friend-newcomer";
import { FriendError, addFriendByCode } from "@/lib/friends";
import { formatInviteCode, inviteCodeFromLink } from "@/lib/invite-code";
import { openName } from "@/lib/invite-group";
import { joinedAs, seeOther } from "@/lib/join-session";
import { clientKey, rateLimit } from "@/lib/rate-limit";
import { countUsage } from "@/lib/usage-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ code: string }> };

/**
 * Join on a friend link's page seen signed out (app/f/[code]): a new
 * listener named as typed, friends with whoever sent the link. A phone that
 * turns out to be signed in becomes their friend as that account and makes
 * no other. A POST from the tap, never the GET, which Messages opens for its
 * preview. The circle link's twin (app/c/[code]/go).
 */
export async function POST(req: Request, ctx: Ctx) {
  if (crossSite(req)) return seeOther("/login");
  const { code } = await ctx.params;
  const typed = inviteCodeFromLink(code);
  if (!typed) return seeOther("/login?error=invite");
  const back = `/f/${formatInviteCode(typed)}`;

  const token = (req.headers.get("cookie") ?? "")
    .split(/;\s*/)
    .find((c) => c.startsWith(`${SESSION_COOKIE}=`))
    ?.slice(SESSION_COOKIE.length + 1);
  const session = await liveSession(token && decodeURIComponent(token));
  if (session) {
    try {
      const { id } = await addFriendByCode(session.accountId, typed);
      return seeOther(`/friend/${id}`);
    } catch (err) {
      if (err instanceof FriendError) return seeOther(back);
      throw err;
    }
  }

  const form = await req.formData().catch(() => null);
  const name = openName(form?.get("f"), form?.get("l"));
  if (!name) {
    countUsage("join:bad-name");
    return seeOther(`${back}?error=name`);
  }
  // The circle link's bound and its bucket, shared: ten new accounts a day
  // from one address, whichever kind of link made them.
  if (!rateLimit(`circle-join:${clientKey(req)}`, 10, 86_400).ok) return seeOther("/login?error=limited");
  const joined = await joinFriendAsNew(typed, name);
  if ("refused" in joined) {
    if (joined.refused !== "gone") countUsage("join:full");
    return seeOther(back);
  }
  countUsage("join:done");
  return joinedAs(joined.accountId, "/joined?greet=1");
}
