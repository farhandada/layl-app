/**
 * The signed-in role, for server components deciding what to draw.
 *
 * Display only. What a listener may *do* is decided in proxy.ts on every
 * request; this exists so the screens don't offer buttons that would be
 * refused. Falls back to "listener" on anything unreadable — showing too
 * little is a missing button, showing too much is a button that errors.
 */
import { cookies } from "next/headers";
import { SESSION_COOKIE, sessionRole, type Role } from "@/lib/auth";

export async function getRole(): Promise<Role> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  return (await sessionRole(token)) ?? "listener";
}
