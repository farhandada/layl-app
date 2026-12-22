import { ChevronRight } from "lucide-react";
import BackButton from "@/components/back-button";
import FriendLinkRow from "@/components/friend-link-row";
import PrefetchLink from "@/components/prefetch-link";
import { AccountPicture } from "@/components/account-avatar";
import { currentAccount } from "@/lib/account";
import { parseAvatar } from "@/lib/account-identity";
import type { Role } from "@/lib/auth";
import { getFriends } from "@/lib/friends";

export const dynamic = "force-dynamic";
export const metadata = { title: "Friends · Layl" };

/**
 * Friends: everyone whose profile you may open, behind the line under your
 * name on the account screen (the owner's pick 3, Dec 21 2026: "it kind of
 * emulates followers"). The people in your circles, circle by circle, then
 * anyone who came by your link; each row opens their profile
 * (app/(app)/friend/[id]). No requests: a circle or a link is the whole of
 * it (lib/friends.ts).
 */
export default async function FriendsPage() {
  const { accountId } = await currentAccount();
  const friends = await getFriends(accountId);

  return (
    <div data-page className="page-push mx-auto max-w-2xl px-4 pt-1 pb-6 md:px-8 md:pt-10">
      <BackButton fallback="/account" />
      <h1 className="mt-1 mb-5 text-3xl font-bold tracking-tight">Friends</h1>
      {friends.length === 0 ? (
        <p className="text-sm text-muted">Your circles and anyone you add</p>
      ) : (
        <ul className="overflow-hidden rounded-2xl bg-surface [&>*+*]:border-t [&>*+*]:border-border/70 [&>*+*]:[border-image:linear-gradient(to_right,transparent_70px,var(--color-border)_70px)_1]">
          {friends.map((f) => (
            <li key={f.id}>
              <PrefetchLink href={`/friend/${f.id}`} className="flex min-h-[66px] items-center gap-3.5 px-3.5 transition active:bg-surface-2/60">
                <AccountPicture size={44} role={f.role as Role} name={f.name} avatar={parseAvatar(f.avatar)} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-base">{f.name}</span>
                  <span className="block truncate text-[13px] text-muted">{f.circle ?? "Friend"}</span>
                </span>
                {f.streakDays ? (
                  <span className="shrink-0 text-sm text-muted tabular-nums">
                    {f.streakDays} {f.streakDays === 1 ? "day" : "days"}
                  </span>
                ) : null}
                <ChevronRight aria-hidden size={18} className="shrink-0 text-muted" />
              </PrefetchLink>
            </li>
          ))}
        </ul>
      )}
      <FriendLinkRow />
    </div>
  );
}
