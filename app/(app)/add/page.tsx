import { redirect } from "next/navigation";
import AddSoon from "@/components/add-soon";
import { currentAccount } from "@/lib/account";

export const dynamic = "force-dynamic";
export const metadata = { title: "Add · Layl" };

/**
 * What a tester's Add tab opens: the tab is there, the feature isn't yet.
 *
 * The owner's ask, Nov 21 2026, on seeing the tester view with four tabs:
 * show Add on the right as it is for them, and say it's coming. Adding your
 * own recordings is what sets the app apart, and the first round of testers
 * is listen-only, so without this nothing told a tester it exists at all.
 *
 * Its own address rather than /admin, on purpose: proxy.ts sends a tester
 * away from /admin and refuses /api/admin, and that stays the whole of what
 * keeps a tester from adding. Nothing here loosens it; this page reads
 * nothing and posts nothing. The owner's tab still goes to /admin, and the
 * owner landing here by address is sent on to it.
 *
 * What it shows is components/add-soon.tsx: how adding will work, a moving
 * card at a time (Nov 23 2026; it was an icon and "Coming soon").
 */
export default async function AddSoonPage() {
  const { role } = await currentAccount();
  if (role === "admin") redirect("/admin");

  return <AddSoon />;
}
