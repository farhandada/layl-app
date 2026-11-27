"use client";

import { usePathname } from "next/navigation";
import BackButton from "@/components/back-button";
import { Skeleton, SkeletonTrackRows } from "@/components/skeleton";

/**
 * Every screen under /account shares this one loading boundary, so it draws
 * the shape of the screen being opened, read from the address. Until Nov 27
 * 2026 it drew the account screen for all of them: Settings, Notifications
 * and Recently played opened on a big round picture and a row of faces, then
 * jumped to a title and a list. Each sub-page's real title is drawn as text
 * in the page's own size, so the one thing in the placeholder that isn't
 * grey is already where it ends up. Measured at 393px.
 */
type Sub = { title: string; big: boolean; body: "settings" | "rows" | "cards" | "text"; back: string };

const SUBS: Record<string, Sub> = {
  settings: { title: "Settings", big: true, body: "settings", back: "/account" },
  notifications: { title: "Notifications", big: true, body: "cards", back: "/account/settings" },
  history: { title: "Recently played", big: false, body: "rows", back: "/account" },
  privacy: { title: "Privacy Policy", big: true, body: "text", back: "/account/settings" },
  testers: { title: "Testers", big: false, body: "cards", back: "/account/settings" },
  timings: { title: "Check timings", big: false, body: "cards", back: "/account/settings" },
  "audio-log": { title: "Audio log", big: false, body: "text", back: "/account/settings" },
};

export default function AccountLoading() {
  const pathname = usePathname();
  const sub = SUBS[/^\/account\/([^/]+)/.exec(pathname)?.[1] ?? ""];
  return sub ? <SubPage sub={sub} /> : <AccountScreen />;
}

/** The account screen: back and gear at 4, the 112px picture at 68. */
function AccountScreen() {
  return (
    <div role="status" aria-label="Loading" className="mx-auto max-w-2xl px-4 pt-1 md:px-8 md:pt-10">
      <div className="flex h-[52px] items-start justify-between">
        <BackButton fallback="/" />
        <Skeleton className="mt-1 h-11 w-11 rounded-full md:hidden" />
      </div>
      <div className="mt-3 mb-4 flex items-end gap-4">
        <Skeleton className="h-28 w-28 shrink-0 rounded-full" />
        <div className="flex-1 pb-1">
          <Skeleton className="mb-2 h-9 w-40" />
          <Skeleton className="h-4 w-52" />
        </div>
      </div>
      <Skeleton className="mb-12 h-7 w-[71px] rounded-full" />
      <Skeleton className="mb-3 h-6 w-56" />
      <div className="mb-8 flex gap-3.5">
        <Skeleton className="h-26 w-26 rounded-full" />
        <Skeleton className="h-26 w-26 rounded-full" />
        <Skeleton className="h-26 w-26 rounded-full" />
      </div>
    </div>
  );
}

function SubPage({ sub }: { sub: Sub }) {
  const title =
    sub.body === "text" && sub.title === "Privacy Policy"
      ? "text-[32px] leading-tight font-semibold tracking-[-0.02em]"
      : sub.big
        ? "mt-1 mb-5 text-3xl font-bold tracking-tight"
        : "mt-2 mb-6 text-2xl font-bold tracking-tight";
  return (
    <div role="status" aria-label="Loading" className="mx-auto max-w-2xl px-4 pt-1 md:px-8 md:pt-10">
      <BackButton fallback={sub.back} />
      <h1 className={title}>{sub.title}</h1>
      {sub.body === "settings" && (
        <>
          {/* The profile card at 112, then a group heading and its rows. */}
          <Skeleton className="h-[84px] w-full rounded-2xl" />
          <Skeleton className="mt-7 ml-1 h-3 w-20" />
          <Skeleton className="mt-[13px] h-[137px] w-full rounded-2xl" />
          <Skeleton className="mt-7 ml-1 h-3 w-20" />
          <Skeleton className="mt-[13px] h-[52px] w-full rounded-2xl" />
        </>
      )}
      {sub.body === "rows" && (
        <>
          <Skeleton className="mb-1 h-4 w-14" />
          <SkeletonTrackRows count={8} />
        </>
      )}
      {sub.body === "cards" && (
        <div className="space-y-2.5">
          <Skeleton className="h-[92px] w-full rounded-2xl" />
          <Skeleton className="h-[74px] w-full rounded-2xl" />
          <Skeleton className="h-[74px] w-full rounded-2xl" />
        </div>
      )}
      {sub.body === "text" && (
        <div className="mt-2 space-y-3">
          <Skeleton className="h-4 w-40" />
          <Skeleton className="mt-6 h-4 w-full" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-4/5" />
        </div>
      )}
    </div>
  );
}
