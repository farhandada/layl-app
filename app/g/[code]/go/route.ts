import { clientKey, rateLimit } from "@/lib/rate-limit";
import { formatInviteCode, inviteCodeFromLink } from "@/lib/invite-code";
import { findInviteGroup, joinOpenGroup, openName } from "@/lib/invite-group";
import { joinedAs, seeOther } from "@/lib/join-session";
import { crossSite } from "@/lib/cross-site";
import { spendInviteLink } from "@/lib/testers";
import { countUsage } from "@/lib/usage-store";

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
  if (group && group.spotsLeft !== null) return joinOpen(req, group.id, typed!, form);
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

/**
 * Join on an open link (app/g/[code]/page.tsx): a new listener named as
 * typed. Three new accounts a day from one address, on top of sign-in's own
 * limit, so a script can't take every spot.
 */
async function joinOpen(req: Request, groupId: string, code: string, form: FormData | null) {
  const back = `/g/${formatInviteCode(code)}`;
  const name = openName(form?.get("f"), form?.get("l"));
  if (!name) {
    countUsage("join:bad-name");
    return seeOther(`${back}?error=name`);
  }
  if (!rateLimit(`open-join:${clientKey(req)}`, 3, 86_400).ok) return seeOther("/login?error=limited");
  const joined = await joinOpenGroup(groupId, name);
  if (!joined) {
    countUsage("join:full");
    return seeOther(back);
  }
  countUsage("join:done");
  return joinedAs(joined.id, "/joined?greet=1");
}
