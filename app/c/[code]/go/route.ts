import { liveSession } from "@/lib/account-access";
import { SESSION_COOKIE } from "@/lib/auth";
import { joinCircleAsNew } from "@/lib/circle-newcomer";
import { CircleError, joinCircle } from "@/lib/circles";
import { crossSite } from "@/lib/cross-site";
import { formatInviteCode, inviteCodeFromLink } from "@/lib/invite-code";
import { openName } from "@/lib/invite-group";
import { joinedAs, seeOther } from "@/lib/join-session";
import { clientKey, rateLimit } from "@/lib/rate-limit";
import { countUsage } from "@/lib/usage-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ code: string }> };

/**
 * Join on a circle's page seen signed out (app/c/[code]): a new listener
 * named as typed, put straight into the circle. A phone that turns out to be
 * signed in (Back, or a second tap) joins as that account and makes no other.
 * A POST from the tap, never the GET, which Messages opens for its preview.
 */
export async function POST(req: Request, ctx: Ctx) {
  if (crossSite(req)) return seeOther("/login");
  const { code } = await ctx.params;
  const typed = inviteCodeFromLink(code);
  if (!typed) return seeOther("/login?error=invite");
  const back = `/c/${formatInviteCode(typed)}`;

  const token = (req.headers.get("cookie") ?? "")
    .split(/;\s*/)
    .find((c) => c.startsWith(`${SESSION_COOKIE}=`))
    ?.slice(SESSION_COOKIE.length + 1);
  const session = await liveSession(token && decodeURIComponent(token));
  if (session) {
    try {
      const { id } = await joinCircle(session.accountId, typed);
      return seeOther(`/circles/${id}`);
    } catch (err) {
      if (err instanceof CircleError) return seeOther(back);
      throw err;
    }
  }

  const form = await req.formData().catch(() => null);
  const name = openName(form?.get("f"), form?.get("l"));
  if (!name) {
    countUsage("join:bad-name");
    return seeOther(`${back}?error=name`);
  }
  // Ten new accounts a day from one address: a family on one wifi fills a
  // circle of eight, and a script can't take every spot on Layl.
  if (!rateLimit(`circle-join:${clientKey(req)}`, 10, 86_400).ok) return seeOther("/login?error=limited");
  const joined = await joinCircleAsNew(typed, name);
  if ("refused" in joined) {
    if (joined.refused !== "gone") countUsage("join:full");
    return seeOther(back);
  }
  countUsage("join:done");
  // `greet`: this page said no one's name, so first-open's own welcome does.
  return joinedAs(joined.accountId, "/joined?greet=1");
}
