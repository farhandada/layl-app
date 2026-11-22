"use client";

import { createContext, useContext, useMemo, useState } from "react";
import type { Role } from "@/lib/auth";
import { parseAvatar, type Avatar } from "@/lib/account-identity";

/**
 * Who is holding this phone: the owner, or a tester and their name.
 *
 * Read by the controls that change the library — the ⋮ menus, Add, editing —
 * so a tester isn't shown buttons the server refuses (proxy.ts). Hearts and
 * playlists are not among them: those are each account's own, and a tester
 * keeps theirs. Defaults to admin so a component rendered outside the
 * provider behaves as it always did.
 */
type Who = {
  role: Role;
  name: string | null;
  accountId: string;
  /** The picture this account picked, or null for its default initial. */
  avatar: Avatar | null;
  setAvatar: (avatar: Avatar | null) => void;
};
const RoleContext = createContext<Who>({
  role: "admin",
  name: null,
  accountId: "owner",
  avatar: null,
  setAvatar: () => {},
});

export function RoleProvider({
  role,
  name = null,
  accountId,
  avatar: storedAvatar = null,
  children,
}: {
  role: Role;
  name?: string | null;
  accountId: string;
  /** Account.avatar as stored. */
  avatar?: string | null;
  children: React.ReactNode;
}) {
  // Held here, seeded from the server, so a pick shows on every picture on
  // the phone at once — the one on Home is drawn by a layout that is not
  // re-rendered when the account screen saves.
  const [avatar, setAvatar] = useState<Avatar | null>(() => parseAvatar(storedAvatar));
  const value = useMemo(
    () => ({ role, name, accountId, avatar, setAvatar }),
    [role, name, accountId, avatar],
  );
  return <RoleContext.Provider value={value}>{children}</RoleContext.Provider>;
}

/** The picture this account picked, and how to change it on this phone. */
export function useAvatar(): [Avatar | null, (avatar: Avatar | null) => void] {
  const { avatar, setAvatar } = useContext(RoleContext);
  return [avatar, setAvatar];
}

/**
 * Whose this phone's saved state is — for stamping what's kept in the
 * browser (the player's queue) so it is never restored under someone else.
 */
export function useAccountId(): string {
  return useContext(RoleContext).accountId;
}

/** Which sign-in this is — for drawing who you are, not for deciding what you may do. */
export function useRole(): Role {
  return useContext(RoleContext).role;
}

/** A tester's own name; null for the owner, whose identity is fixed. */
export function useAccountName(): string | null {
  return useContext(RoleContext).name;
}

/** Whether this sign-in may change the library itself (not just its own lists). */
export function useCanEdit(): boolean {
  return useContext(RoleContext).role === "admin";
}
