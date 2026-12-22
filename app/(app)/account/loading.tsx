"use client";

import { Pencil } from "lucide-react";
import { usePathname } from "next/navigation";
import BackButton from "@/components/back-button";
import ProfileSky from "@/components/profile-sky";
import ProfileColour from "@/components/profile-colour";
import { AccountPicture } from "@/components/account-avatar";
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
  history: { title: "History", big: true, body: "rows", back: "/account" },
  friends: { title: "Friends", big: true, body: "rows", back: "/account" },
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

/**
 * The account screen: the same night sky, back and gear, the 104px picture
 * centred, then the numbers card and the month (app/(app)/account/page.tsx).
 *
 * In the colour of the person's picture, and the picture itself in its halo,
 * both known on the phone before the page answers: drawn green and grey, the
 * screen opened green and turned blue a moment later (the owner, Dec 16
 * 2026, from Home's picture: "the loading thing isn't showing the right
 * colors").
 */
function AccountScreen() {
  return (
    <ProfileColour
      page={false}
      role="status"
      aria-label="Loading"
      className="relative mx-auto max-w-2xl px-4 pt-1 md:px-8 md:pt-10"
    >
      <ProfileSky />
      <div className="profile-ease relative">
        <div className="flex h-11 items-center justify-between">
          <BackButton fallback="/" />
          <Skeleton className="h-11 w-11 rounded-full" />
        </div>
        <div className="mt-1 flex flex-col items-center">
          <div className="rounded-full shadow-[0_0_0_10px_color-mix(in_srgb,var(--color-accent)_6%,transparent),0_0_60px_10px_color-mix(in_srgb,var(--color-accent)_18%,transparent)]">
            <span className="relative block">
              <AccountPicture size={104} />
              {/* The picture's pencil (avatar-picker.tsx), or it appears with the page. */}
              <span className="absolute right-0 bottom-0 flex h-8 w-8 items-center justify-center rounded-full bg-surface-2 text-text ring-2 ring-bg">
                <Pencil size={14} />
              </span>
            </span>
          </div>
          <Skeleton className="mt-5 h-8 w-36" />
          <Skeleton className="mt-2 h-3.5 w-24" />
        </div>
        <Skeleton className="mt-14 h-[152px] w-full rounded-[20px]" />
        <Skeleton className="mt-7 h-6 w-28" />
        <Skeleton className="mt-3 h-[250px] w-full rounded-2xl" />
      </div>
    </ProfileColour>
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
          {/* A group heading and its rows, then the next. */}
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
