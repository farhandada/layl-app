"use client";

import PrefetchLink from "@/components/prefetch-link";
import Emblem from "@/components/emblems";
import { useAccountName, useAvatar, useRole } from "@/components/role-provider";
import { identityFor, type Avatar } from "@/lib/account-identity";
import type { Role } from "@/lib/auth";

/**
 * The account's picture, and the way into the account screen from the top
 * left of Home and Library — where Spotify puts it.
 *
 * The account's initial in Arabic, in the role's own colour (see
 * lib/account-identity.ts). Chosen in Nov 2026 from three drafts — a Latin
 * initial, the sign-in moon, this — over a person silhouette on the accent
 * gradient, which the user said looked generated.
 *
 * `role` is passed by the account screen, a server component; everywhere
 * else reads it from the provider.
 *
 * Since Nov 2026 an account can pick its own: an emblem or an Arabic letter,
 * and a colour (components/avatar-picker.tsx). `avatar` is passed only by the
 * picker, to draw a choice before it is made; `null` there means "the
 * default", which is not the same as leaving it out.
 */
export function AccountPicture({
  size,
  role,
  name,
  avatar,
}: {
  size: number;
  role?: Role;
  name?: string | null;
  avatar?: Avatar | null;
}) {
  const fromContext = useRole();
  const nameFromContext = useAccountName();
  const [picked] = useAvatar();
  const who = identityFor(role ?? fromContext, name ?? nameFromContext, avatar === undefined ? picked : avatar);
  return (
    <span
      aria-hidden
      className="flex shrink-0 items-center justify-center rounded-full bg-surface-2 font-arabic leading-none font-bold"
      style={{
        width: size,
        height: size,
        color: who.ink,
        boxShadow: `inset 0 0 0 ${Math.max(1.5, size / 48)}px ${who.ring}`,
        fontSize: Math.round(size * 0.6),
      }}
    >
      {who.emblem ? (
        <Emblem id={who.emblem} size={Math.round(size * 0.6)} />
      ) : (
        <span
            style={{ transform: `translate(${-(who.left ?? 0)}em, ${-who.lift}em)` }}
            className="block"
          >
          {who.initial}
        </span>
      )}
    </span>
  );
}

/** A 32px picture inside a 48px target, pulled left so the picture sits on the page margin. */
export default function AccountAvatar() {
  return (
    <PrefetchLink
      href="/account"
      aria-label="Account"
      className="-m-2 flex h-12 w-12 shrink-0 items-center justify-center rounded-full"
    >
      <AccountPicture size={32} />
    </PrefetchLink>
  );
}
