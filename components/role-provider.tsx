"use client";

import { createContext, useContext } from "react";
import type { Role } from "@/lib/auth";

/**
 * Whether the person holding this phone can change the library.
 *
 * Read by the controls that write — the heart, the ⋮ menus, Add, playlists —
 * so a tester signed in with LISTENER_PASSWORD isn't shown buttons the server
 * refuses (proxy.ts). Defaults to admin so a component rendered outside the
 * provider behaves as it always did.
 */
const RoleContext = createContext<Role>("admin");

export function RoleProvider({ role, children }: { role: Role; children: React.ReactNode }) {
  return <RoleContext.Provider value={role}>{children}</RoleContext.Provider>;
}

/** Which sign-in this is — for drawing who you are, not for deciding what you may do. */
export function useRole(): Role {
  return useContext(RoleContext);
}

export function useCanEdit(): boolean {
  return useContext(RoleContext) === "admin";
}
