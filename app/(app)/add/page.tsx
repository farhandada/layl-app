import { redirect } from "next/navigation";
import AddLinks from "@/components/add-links";
import { currentAccount } from "@/lib/account";
import { myLinks } from "@/lib/link-requests";

export const dynamic = "force-dynamic";
export const metadata = { title: "Add · Layl" };

/**
 * A tester's Add tab: send a link, and see what became of the ones sent
 * (components/add-links.tsx; lib/link-requests.ts).
 *
 * It said adding was coming from Nov 21 2026 until Dec 8, when the owner
 * opened it this far for a hundred new people: the link comes to the owner,
 * the owner's Mac imports it, the sender is told.
 *
 * Its own address rather than /admin, on purpose: proxy.ts sends a tester
 * away from /admin and refuses /api/admin, and that stays the whole of what
 * keeps a tester from importing. The one thing a tester may post is their
 * own link (/api/link-requests, in TESTER_WRITES), which runs nothing. The
 * owner's tab still goes to /admin, and the owner landing here by address
 * is sent on to it.
 */
export default async function AddPage() {
  const { role, accountId } = await currentAccount();
  if (role === "admin") redirect("/admin");

  return <AddLinks initial={await myLinks(accountId)} />;
}
