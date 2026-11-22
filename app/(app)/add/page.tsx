import { redirect } from "next/navigation";
import { Upload } from "lucide-react";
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
 */
export default async function AddSoonPage() {
  const { role } = await currentAccount();
  if (role === "admin") redirect("/admin");

  return (
    <div className="mx-auto flex min-h-[70dvh] max-w-md flex-col items-center justify-center px-6 text-center">
      <div className="mb-5 flex h-16 w-16 items-center justify-center rounded-2xl bg-surface-2 text-accent">
        <Upload size={28} aria-hidden />
      </div>
      <h1 className="text-2xl font-semibold tracking-tight">Add your own recitations</h1>
      <p className="mt-2 text-sm text-muted">From a file or a link</p>
      <span className="mt-5 inline-flex items-center gap-2 rounded-full bg-accent-soft/60 px-3.5 py-1.5 text-xs font-semibold text-accent">
        <span className="h-1.5 w-1.5 rounded-full bg-accent" aria-hidden />
        Coming soon
      </span>
    </div>
  );
}
