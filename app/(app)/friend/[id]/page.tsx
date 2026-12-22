import type { CSSProperties } from "react";
import { notFound, redirect } from "next/navigation";
import BackButton from "@/components/back-button";
import FriendMenu from "@/components/friend-menu";
import ProfileSky from "@/components/profile-sky";
import ProfileColour from "@/components/profile-colour";
import TrackList from "@/components/track-list";
import { AccountPicture } from "@/components/account-avatar";
import { Ranking } from "@/components/most-listened-sheet";
import { currentAccount } from "@/lib/account";
import { defaultColor, parseAvatar } from "@/lib/account-identity";
import type { Role } from "@/lib/auth";
import { getFriendProfile } from "@/lib/friends";
import { getTracksByIds } from "@/lib/queries";

export const dynamic = "force-dynamic";
export const metadata = { title: "Friend · Layl" };

/** When each part starts, in ms: the picture, the name, the numbers, then the pedestal. */
const AT = { name: 80, card: 160, count: 260, heading: 320, ranking: 420, repeat: 900 };

const delay = (ms: number) => ({ "--d": `${ms}ms` }) as CSSProperties;

/**
 * A friend's profile (the owner's picks, Dec 21 2026, mockups/friends/): your
 * own account screen's shape in *their* colour, the streak and the best,
 * their most listened reciters this month on Home's pedestal with fourth and
 * fifth listed under it as the Most listened sheet lists them, and what they
 * have on repeat. Order only: no minutes, no plays (lib/friends.ts, which is
 * also the gate; anyone not a friend gets the 404 a wrong id gets).
 *
 * It opens with one pass of motion and is then still (the owner: "really
 * good animations"): the numbers count up, the steps rise third to first,
 * each face lands on its step, and first place flares gold once. All of it
 * is CSS on the existing `podium-*` keyframes, so it starts with the first
 * paint and is skipped under reduced motion.
 */
export default async function FriendPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { accountId } = await currentAccount();
  if (id === accountId) redirect("/account");
  const profile = await getFriendProfile(accountId, id);
  if (!profile) notFound();

  const role = profile.role as Role;
  const avatar = parseAvatar(profile.avatar);
  // Read as the viewer, so a heart or a resume point on these rows is the
  // viewer's own and never the friend's; back in the friend's order.
  const found = profile.shown ? await getTracksByIds(profile.onRepeatIds) : [];
  const onRepeat = profile.shown ? profile.onRepeatIds.flatMap((t) => found.find((f) => f.id === t) ?? []) : [];

  return (
    <ProfileColour color={avatar?.color ?? defaultColor(role)} className="page-push relative mx-auto max-w-2xl px-4 pb-10 md:px-8">
      <ProfileSky />
      <header className="profile-ease relative pt-1 md:pt-10">
        <div className="flex min-h-11 items-center justify-between">
          <BackButton fallback="/account/friends" />
          {profile.link && <FriendMenu id={profile.id} name={profile.name} />}
        </div>
        <div className="mt-1 flex flex-col items-center text-center">
          <div className="podium-up relative rounded-full shadow-[0_0_0_10px_color-mix(in_srgb,var(--color-accent)_6%,transparent),0_0_60px_10px_color-mix(in_srgb,var(--color-accent)_18%,transparent)]">
            <AccountPicture size={104} role={role} name={profile.name} avatar={avatar} />
          </div>
          <h1
            className="podium-up mt-4 max-w-full truncate text-[30px] leading-tight font-extrabold tracking-[-0.03em]"
            style={delay(AT.name)}
          >
            {profile.name}
          </h1>
          <p className="podium-up mt-0.5 text-[13px] text-text/70" style={delay(AT.name)}>
            {profile.circle ?? "Friend"}
          </p>
        </div>
      </header>

      <div className="profile-ease relative mt-14 [--profile-delay:160ms]">
        {profile.shown ? (
          <>
            <section
              className="podium-up mt-6 flex items-end justify-between gap-4 rounded-[20px] bg-surface px-[18px] pt-[15px] pb-4"
              style={delay(AT.card)}
            >
              <div className="min-w-0">
                <p className="text-xs text-muted">Streak</p>
                {profile.streakDays ? (
                  <p className="text-[40px] leading-[1.05] font-bold tracking-[-0.035em] text-accent tabular-nums">
                    <Count n={profile.streakDays} at={AT.count} />
                  </p>
                ) : (
                  <p className="text-[22px] leading-[1.9] font-semibold text-muted">None yet</p>
                )}
              </div>
              {profile.bestDays > 0 && (
                <div className="pb-[3px] text-right">
                  <p className="text-xs text-muted">Best</p>
                  <p className="text-[22px] font-bold tabular-nums">
                    <Count n={profile.bestDays} at={AT.count + 80} />
                  </p>
                </div>
              )}
            </section>

            {profile.reciters.length > 0 && (
              <section className="mt-7">
                <h2 className="podium-up text-lg font-bold tracking-tight" style={delay(AT.heading)}>
                  Most listened this month
                </h2>
                <div className="podium-up mt-3 overflow-hidden rounded-[20px] bg-surface pt-5" style={delay(AT.heading + 60)}>
                  <Ranking list={profile.reciters} wait={AT.ranking} glint />
                </div>
              </section>
            )}

            {onRepeat.length > 0 && (
              <section className="podium-up mt-7" style={delay(AT.repeat)}>
                <h2 className="mb-1 text-lg font-bold tracking-tight">On repeat</h2>
                <TrackList tracks={onRepeat} showReciter showNumber={false} roomy />
              </section>
            )}
          </>
        ) : (
          <p className="podium-up mt-10 text-center text-[15px] text-muted" style={delay(AT.card)}>
            Profile off
          </p>
        )}
      </div>
    </ProfileColour>
  );
}

/**
 * "12 days", the number counted up from nothing (app/globals.css,
 * `count-up`): drawn by a CSS counter, so what is read out is the label.
 */
function Count({ n, at }: { n: number; at: number }) {
  const unit = n === 1 ? "day" : "days";
  return (
    <span>
      <span className="sr-only">
        {n} {unit}
      </span>
      <span aria-hidden="true" className="count-up" style={{ "--count": n, ...delay(at) } as CSSProperties} />
      <span aria-hidden="true"> {unit}</span>
    </span>
  );
}
