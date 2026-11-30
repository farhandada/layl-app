import { clientKey, rateLimit } from "@/lib/rate-limit";
import { formatInviteCode, inviteCodeFromLink } from "@/lib/invite-code";
import { findInviteGroup } from "@/lib/invite-group";
import { joinedAs, seeOther } from "@/lib/join-session";
import { crossSite } from "@/lib/cross-site";
import { spendInviteLink } from "@/lib/testers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ code: string }> };

/**
 * A name tapped on a group invite (app/g/[code]/page.tsx): signs that member
 * in and spends their link, so the name is taken for everyone else. A POST
 * from the tap, never the page's GET, for the reason the single invite gives:
 * WhatsApp and Messages open links to draw a preview. The member must be in
 * *this* group, so a group's link can't be pointed at any other tester's id.
 */
export async function POST(req: Request, ctx: Ctx) {
  if (crossSite(req)) return seeOther("/login");
  if (!rateLimit(`login:${clientKey(req)}`, 10, 600).ok) return seeOther("/login?error=limited");
  const { code } = await ctx.params;
  const typed = inviteCodeFromLink(code);
  const group = typed ? await findInviteGroup(typed) : null;
  const form = await req.formData().catch(() => null);
  const who = form?.get("who");
  const member = group?.members.find((m) => m.id === who);
  if (!group || !member) {
    await new Promise((r) => setTimeout(r, 600));
    return seeOther("/login?error=invite");
  }
  // Taken in the meantime (two phones, one name): back to the names, which
  // now show it as joined.
  if (!(await spendInviteLink(member.id))) return seeOther(`/g/${formatInviteCode(typed!)}`);
  // `greet`: the names page said no one's name, so first-open's own
  // "Welcome, Farah." comes first, which a single invite's page already was.
  return joinedAs(member.id, "/joined?greet=1");
}
